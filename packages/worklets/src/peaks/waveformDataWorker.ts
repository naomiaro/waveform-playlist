/**
 * The worker that turns audio channels into the binary format of
 * waveform-data.js (the `.dat` layout), at one scale, off the main thread.
 * Both editors use it; each makes a `WaveformData` of the result.
 *
 * The script is the generateWaveformData algorithm adapted from BBC's
 * waveform-data.js (MIT licensed, adapted from Audacity), with the fix for the
 * upstream trailing-bin offset bug in 16-bit multi-channel data, and with samples
 * over full scale clamped before their min and max are taken. It runs from
 * a `blob:` URL ({@link startSourceWorker}).
 */

import { startSourceWorker, workerErrorText, type SourceWorker } from '@waveform-playlist/core';

/**
 * Self-contained worker source.
 * Contains the generateWaveformData function from waveform-data.js/src/waveform-generator.js
 * (MIT License, BBC). Pure JS, zero dependencies.
 */
const workerSource = `
"use strict";

var INT8_MAX = 127;
var INT8_MIN = -128;
var INT16_MAX = 32767;
var INT16_MIN = -32768;

function calculateWaveformDataLength(audio_sample_count, scale) {
  var data_length = Math.floor(audio_sample_count / scale);
  var samples_remaining = audio_sample_count - (data_length * scale);
  if (samples_remaining > 0) {
    data_length++;
  }
  return data_length;
}

function generateWaveformData(options) {
  var scale = options.scale;
  var amplitude_scale = options.amplitude_scale;
  var split_channels = options.split_channels;
  var length = options.length;
  var sample_rate = options.sample_rate;
  var channels = options.channels.map(function(channel) {
    return new Float32Array(channel);
  });
  var output_channels = split_channels ? channels.length : 1;
  var header_size = 24;
  var data_length = calculateWaveformDataLength(length, scale);
  var bytes_per_sample = options.bits === 8 ? 1 : 2;
  var total_size = header_size + data_length * 2 * bytes_per_sample * output_channels;
  var buffer = new ArrayBuffer(total_size);
  var data_view = new DataView(buffer);

  var scale_counter = 0;
  var offset = header_size;

  var min_value = new Array(output_channels);
  var max_value = new Array(output_channels);

  for (var channel = 0; channel < output_channels; channel++) {
    min_value[channel] = Infinity;
    max_value[channel] = -Infinity;
  }

  var range_min = options.bits === 8 ? INT8_MIN : INT16_MIN;
  var range_max = options.bits === 8 ? INT8_MAX : INT16_MAX;

  // The sample, not the min and max apart: samples that are all over full scale
  // (one, at a scale of 1) would leave the other of the two out of range, and it
  // would wrap round.
  function clampToRange(sample) {
    return Math.max(range_min, Math.min(range_max, sample));
  }

  data_view.setInt32(0, 2, true);
  data_view.setUint32(4, options.bits === 8, true);
  data_view.setInt32(8, sample_rate, true);
  data_view.setInt32(12, scale, true);
  data_view.setInt32(16, data_length, true);
  data_view.setInt32(20, output_channels, true);

  for (var i = 0; i < length; i++) {
    var sample = 0;

    if (output_channels === 1) {
      for (var ch = 0; ch < channels.length; ++ch) {
        sample += channels[ch][i];
      }
      sample = clampToRange(Math.floor(range_max * sample * amplitude_scale / channels.length));

      if (sample < min_value[0]) {
        min_value[0] = sample;
      }
      if (sample > max_value[0]) {
        max_value[0] = sample;
      }
    }
    else {
      for (var ch2 = 0; ch2 < output_channels; ++ch2) {
        sample = clampToRange(Math.floor(range_max * channels[ch2][i] * amplitude_scale));

        if (sample < min_value[ch2]) {
          min_value[ch2] = sample;
        }
        if (sample > max_value[ch2]) {
          max_value[ch2] = sample;
        }
      }
    }

    if (++scale_counter === scale) {
      for (var ch3 = 0; ch3 < output_channels; ch3++) {
        if (options.bits === 8) {
          data_view.setInt8(offset++, min_value[ch3]);
          data_view.setInt8(offset++, max_value[ch3]);
        }
        else {
          data_view.setInt16(offset, min_value[ch3], true);
          data_view.setInt16(offset + 2, max_value[ch3], true);
          offset += 4;
        }
        min_value[ch3] = Infinity;
        max_value[ch3] = -Infinity;
      }
      scale_counter = 0;
    }
  }

  if (scale_counter > 0) {
    for (var ch4 = 0; ch4 < output_channels; ch4++) {
      if (options.bits === 8) {
        data_view.setInt8(offset++, min_value[ch4]);
        data_view.setInt8(offset++, max_value[ch4]);
      }
      else {
        data_view.setInt16(offset, min_value[ch4], true);
        data_view.setInt16(offset + 2, max_value[ch4], true);
        offset += 4;
      }
    }
  }

  return buffer;
}

self.onmessage = function(e) {
  var msg = e.data;
  try {
    var result = generateWaveformData({
      scale: msg.scale,
      bits: msg.bits,
      amplitude_scale: msg.amplitude_scale,
      split_channels: msg.split_channels,
      length: msg.length,
      sample_rate: msg.sample_rate,
      channels: msg.channels
    });
    self.postMessage({ id: msg.id, buffer: result }, [result]);
  } catch (err) {
    self.postMessage({ id: msg.id, error: err.message || String(err) });
  }
};
`;

/** What to make: the channels (transferred to the worker) and the format. */
export interface WaveformDataRequest {
  /** One buffer of 32-bit float samples per channel. Transferred: pass copies. */
  channels: ArrayBuffer[];
  length: number;
  sampleRate: number;
  /** Samples per pixel of the result. */
  scale: number;
  bits: 8 | 16;
  splitChannels: boolean;
}

/** A worker made by {@link createWaveformDataWorker}. */
export interface WaveformDataWorker {
  /** The waveform-data binary (`WaveformData.create` reads it). */
  generate(request: WaveformDataRequest): Promise<ArrayBuffer>;
  /** True once the worker failed or was terminated: every `generate` rejects.
   *  Make a new worker. */
  isTerminated(): boolean;
  /** Ends the worker; the requests still running reject. */
  terminate(): void;
}

/** What `generate` rejects with when the page refuses the worker. */
const REFUSED_MESSAGE =
  'Peaks worker unavailable (a Content Security Policy may block blob: URLs; add blob: to worker-src)';

interface PendingEntry {
  resolve: (buffer: ArrayBuffer) => void;
  reject: (reason: unknown) => void;
}

/**
 * A worker that a page refused: every request rejects. It reports itself as
 * not terminated, since the refusal holds for the page and making it again
 * would only be refused again.
 */
function refusedWorker(err: unknown): WaveformDataWorker {
  const reason = REFUSED_MESSAGE + ': ' + String(err);
  return {
    generate: () => Promise.reject(new Error(reason)),
    isTerminated: () => false,
    terminate() {
      /* nothing runs */
    },
  };
}

/**
 * Starts a worker that makes waveform data. A page that refuses `blob:`
 * workers gets one whose requests reject with the reason. Nothing is logged
 * here: the caller warns once per failed request, naming what it was for.
 */
export function createWaveformDataWorker(): WaveformDataWorker {
  let started: SourceWorker;
  try {
    started = startSourceWorker(workerSource);
  } catch (err) {
    return refusedWorker(err);
  }
  const { worker } = started;
  const pending = new Map<string, PendingEntry>();
  let terminated = false;
  let idCounter = 0;

  const rejectAll = (reason: unknown): void => {
    for (const entry of pending.values()) entry.reject(reason);
    pending.clear();
  };

  worker.onmessage = (e: MessageEvent) => {
    const msg = e.data;
    const entry = pending.get(msg.id);
    if (!entry) {
      console.warn(
        '[waveform-playlist] Peaks worker answered an unknown request: ' + String(msg.id)
      );
      return;
    }
    pending.delete(msg.id);
    if (msg.error) {
      entry.reject(new Error(msg.error));
    } else {
      entry.resolve(msg.buffer);
    }
  };

  /** The worker failed, or sent an answer that cannot be read: it is ended,
   *  and what runs rejects (an unreadable answer would leave it waiting). */
  const fail = (reason: unknown): void => {
    terminated = true;
    started.terminate();
    rejectAll(reason);
  };
  worker.onerror = (e: ErrorEvent) => {
    fail(e.error instanceof Error ? e.error : new Error('Peaks ' + workerErrorText(e)));
  };
  worker.onmessageerror = (e: MessageEvent) => {
    fail(new Error('Peaks ' + workerErrorText(e)));
  };

  return {
    isTerminated: () => terminated,
    generate(request) {
      if (terminated) return Promise.reject(new Error('Peaks worker terminated'));
      const id = String(++idCounter);
      return new Promise<ArrayBuffer>((resolve, reject) => {
        pending.set(id, { resolve, reject });
        worker.postMessage(
          {
            id,
            scale: request.scale,
            bits: request.bits,
            amplitude_scale: 1.0,
            split_channels: request.splitChannels,
            length: request.length,
            sample_rate: request.sampleRate,
            channels: request.channels,
          },
          request.channels
        );
      });
    },
    terminate() {
      terminated = true;
      started.terminate();
      rejectAll(new Error('Peaks worker terminated'));
    },
  };
}
