import { render, screen } from "@testing-library/react";
import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { Chip } from "./chip";
import { Input } from "./input";
import { Label } from "./label";

async function expectNoA11yViolations(container: HTMLElement) {
  const results = await axe.run(container, {
    rules: { "color-contrast": { enabled: false } },
  });
  expect(results.violations).toEqual([]);
}

describe("Input and Label", () => {
  it("associates a label with the input", () => {
    render(
      <>
        <Label htmlFor="email">Email address</Label>
        <Input id="email" type="email" />
      </>,
    );

    expect(screen.getByLabelText("Email address")).toHaveAttribute("type", "email");
  });

  it("exposes invalid state to assistive technology", () => {
    render(
      <>
        <Label htmlFor="email">Email address</Label>
        <Input id="email" aria-invalid="true" />
      </>,
    );

    expect(screen.getByLabelText("Email address")).toHaveAttribute("aria-invalid", "true");
  });

  it("has no axe violations", async () => {
    const { container } = render(
      <>
        <Label htmlFor="name">Full name</Label>
        <Input id="name" />
      </>,
    );

    await expectNoA11yViolations(container);
  });
});

describe("Chip", () => {
  it("communicates selection with aria-pressed", () => {
    const { rerender } = render(<Chip selected>Travel</Chip>);
    const chip = screen.getByRole("button", { name: "Travel" });

    expect(chip).toHaveAttribute("aria-pressed", "true");

    rerender(<Chip>Travel</Chip>);
    expect(chip).toHaveAttribute("aria-pressed", "false");
  });

  it("has no axe violations", async () => {
    const { container } = render(<Chip>Family</Chip>);

    await expectNoA11yViolations(container);
  });
});
