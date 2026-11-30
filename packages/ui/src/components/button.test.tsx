import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { describe, expect, it, vi } from "vitest";

import { Button } from "./button";

async function expectNoA11yViolations(container: HTMLElement) {
  const results = await axe.run(container, {
    rules: { "color-contrast": { enabled: false } },
  });
  expect(results.violations).toEqual([]);
}

describe("Button", () => {
  it("renders the requested variant", () => {
    render(<Button variant="secondary">Save draft</Button>);

    expect(screen.getByRole("button", { name: "Save draft" })).toHaveClass("bg-surface-raised");
  });

  it("supports asChild while keeping link semantics", () => {
    render(
      <Button asChild>
        <a href="/faq">Read the FAQ</a>
      </Button>,
    );

    expect(screen.getByRole("link", { name: "Read the FAQ" })).toHaveAttribute("href", "/faq");
  });

  it("calls onClick and does nothing when disabled", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    const { rerender } = render(<Button onClick={onClick}>Continue</Button>);

    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <Button onClick={onClick} disabled>
        Continue
      </Button>,
    );
    await user.click(screen.getByRole("button", { name: "Continue" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("has no axe violations", async () => {
    const { container } = render(<Button>Accessible action</Button>);

    await expectNoA11yViolations(container);
  });
});
