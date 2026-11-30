import type { Meta, StoryObj } from "@storybook/react-vite";

import { Button } from "./button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "./card";

const meta = {
  title: "Foundations/Card",
  component: Card,
} satisfies Meta<typeof Card>;

export default meta;
type Story = StoryObj<typeof meta>;

export const TemplateCard: Story = {
  render: () => (
    <Card className="w-80">
      <div
        aria-hidden="true"
        className="h-40 rounded-t-xl bg-gradient-to-br from-brand-200 via-brand-100 to-surface-muted"
      />
      <CardHeader>
        <CardTitle>Coastal weekends</CardTitle>
        <CardDescription>A quiet travel series for slow days by the sea.</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-ink-700">From €49 · Lay-flat or perfect-bound</p>
      </CardContent>
      <CardFooter>
        <Button size="sm">Start my design</Button>
        <Button size="sm" variant="ghost">
          Preview
        </Button>
      </CardFooter>
    </Card>
  ),
};
