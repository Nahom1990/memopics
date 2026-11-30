import type { Meta, StoryObj } from "@storybook/react-vite";

import { Button } from "./button";
import { ToastProvider, useToast } from "./toast";

const meta = {
  title: "Foundations/Toast",
  component: ToastProvider,
  args: { children: null },
} satisfies Meta<typeof ToastProvider>;

export default meta;
type Story = StoryObj<typeof meta>;

function ToastDemo() {
  const { toast } = useToast();

  return (
    <div className="flex flex-wrap gap-3">
      <Button
        onClick={() => {
          toast({ title: "Draft saved", description: "Your latest changes are safe." });
        }}
      >
        Save draft
      </Button>
      <Button
        variant="secondary"
        onClick={() => {
          toast({
            title: "Proof approved",
            description: "We will start printing tomorrow.",
            variant: "success",
          });
        }}
      >
        Approve proof
      </Button>
      <Button
        variant="danger"
        onClick={() => {
          toast({ title: "Upload failed", description: "Try again.", variant: "danger" });
        }}
      >
        Simulate failure
      </Button>
    </div>
  );
}

export const Notifications: Story = {
  render: () => (
    <ToastProvider>
      <ToastDemo />
    </ToastProvider>
  ),
};
