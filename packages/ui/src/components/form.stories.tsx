import type { Meta, StoryObj } from "@storybook/react-vite";

import { Chip } from "./chip";
import { Input } from "./input";
import { Label } from "./label";

const meta = {
  title: "Foundations/Forms",
  component: Input,
  args: {
    placeholder: "you@example.com",
  },
} satisfies Meta<typeof Input>;

export default meta;
type Story = StoryObj<typeof meta>;

export const EmailField: Story = {
  render: (args) => (
    <div className="grid w-80 gap-2">
      <Label htmlFor="storybook-email">Email address</Label>
      <Input id="storybook-email" type="email" {...args} />
    </div>
  ),
};

export const InvalidField: Story = {
  render: () => (
    <div className="grid w-80 gap-2">
      <Label htmlFor="storybook-invalid">Email address</Label>
      <Input id="storybook-invalid" type="email" aria-invalid="true" defaultValue="not-an-email" />
      <p className="text-sm text-danger">Enter a valid email address.</p>
    </div>
  ),
};

export const FilterChips: Story = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      <Chip selected>All</Chip>
      <Chip>Travel</Chip>
      <Chip>Romance</Chip>
      <Chip>Family</Chip>
      <Chip>Gifts</Chip>
    </div>
  ),
};
