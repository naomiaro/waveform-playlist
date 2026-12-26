/** One of the two edges of an annotation. */
export type AnnotationEdge = 'start' | 'end';

/** The tempo that says where a tick is: what an edit of a tick-based annotation counts with. */
export interface AnnotationTempo {
  /** Ticks per quarter note. */
  readonly ppqn: number;
  secondsToTicks(seconds: number): number;
  ticksToSeconds(ticks: number): number;
}

/** What limits an edge, whoever moves it. */
export interface AnnotationEdgeLimits {
  /** An edge that touches a neighbour's carries it along; else the neighbour is a hard stop. */
  linkEndpoints: boolean;
  /** How far an end may be moved, in seconds. Default: no end but the limit of an annotation's times. */
  duration?: number;
}
