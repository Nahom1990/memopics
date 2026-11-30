import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { Button } from "./button";
import { ToastProvider, useToast } from "./toast";

function ToastDemo() {
  const { toast } = useToast();

  return (
    <Button
      onClick={() => {
        toast({ title: "Draft saved", description: "Your latest changes are safe." });
      }}
    >
      Save draft
    </Button>
  );
}

describe("Toast", () => {
  it("shows and dismisses a notification", async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ToastDemo />
      </ToastProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Save draft" }));

    expect(await screen.findByText("Draft saved")).toBeInTheDocument();
    expect(screen.getByText("Your latest changes are safe.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Dismiss notification" }));
    await waitFor(() => expect(screen.queryByText("Draft saved")).not.toBeInTheDocument());
  });

  it("throws when used outside the provider", () => {
    expect(() => render(<ToastDemo />)).toThrow(/ToastProvider/);
  });

  it("has no axe violations while a toast is visible", async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ToastDemo />
      </ToastProvider>,
    );
    await user.click(screen.getByRole("button", { name: "Save draft" }));
    await screen.findByText("Draft saved");

    const results = await axe.run(document.body, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });
});
