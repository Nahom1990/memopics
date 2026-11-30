import { render, screen } from "@testing-library/react";
import axe from "axe-core";
import { describe, expect, it } from "vitest";

import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "./card";

describe("Card", () => {
  it("renders a semantic heading and content", () => {
    render(
      <Card>
        <CardHeader>
          <CardTitle>Lay-flat linen</CardTitle>
          <CardDescription>A book that opens completely flat.</CardDescription>
        </CardHeader>
        <CardContent>Starting at €49</CardContent>
        <CardFooter>Made in-house</CardFooter>
      </Card>,
    );

    expect(screen.getByRole("heading", { level: 3, name: "Lay-flat linen" })).toBeInTheDocument();
    expect(screen.getByText("Starting at €49")).toBeInTheDocument();
  });

  it("has no axe violations", async () => {
    const { container } = render(
      <Card>
        <CardHeader>
          <CardTitle>Editorial card</CardTitle>
          <CardDescription>Supporting copy.</CardDescription>
        </CardHeader>
      </Card>,
    );

    const results = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });
});
