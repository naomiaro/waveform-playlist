import type { Meta, StoryObj } from '@storybook/react';
import { ClipHeaderPresentational } from '../components/ClipHeader';

const meta: Meta<typeof ClipHeaderPresentational> = {
  title: 'Components/ClipHeader',
  component: ClipHeaderPresentational,
  parameters: {
    layout: 'padded',
  },
  tags: ['autodocs'],
};

export default meta;
type Story = StoryObj<typeof ClipHeaderPresentational>;

export const Default: Story = {
  args: {
    name: 'Vocals',
    isSelected: false,
  },
};

export const Selected: Story = {
  args: {
    name: 'Vocals',
    isSelected: true,
  },
};

export const LongName: Story = {
  args: {
    name: 'A Very Long Clip Name That Might Overflow',
    isSelected: false,
  },
};

export const ShortName: Story = {
  args: {
    name: 'BGM',
    isSelected: false,
  },
};
