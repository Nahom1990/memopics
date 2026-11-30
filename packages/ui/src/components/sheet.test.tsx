import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { Button } from "./button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "./sheet";

function ExampleSheet() {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button>Open filters</Button>
      </SheetTrigger>
      <SheetContent side="bottom">
        <SheetHeader>
          <SheetTitle>Filter templates</SheetTitle>
          <SheetDescription>Choose a series or a gift recipient.</SheetDescription>
        </SheetHeader>
        <p>Travel, romance, family and more.</p>
      </SheetContent>
    </Sheet>
  );
}

describe("Sheet", () => {
  it("opens from the bottom with an accessible title", async () => {
    const user = userEvent.setup();
    render(<ExampleSheet />);

    await user.click(screen.getByRole("button", { name: "Open filters" }));

    expect(await screen.findByRole("dialog")).toHaveClass("translate-y-full");
    expect(screen.getByRole("heading", { name: "Filter templates" })).toBeInTheDocument();
  });

  it("has no axe violations while open", async () => {
    const user = userEvent.setup();
    render(<ExampleSheet />);
    await user.click(screen.getByRole("button", { name: "Open filters" }));
    await screen.findByRole("dialog");

    const results = await axe.run(document.body, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });
});
