import type { Meta, StoryObj } from "@storybook/react-vite";

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "./accordion";

const meta = {
  title: "Foundations/Accordion",
  component: Accordion,
  args: { type: "single", collapsible: true },
} satisfies Meta<typeof Accordion>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Faq: Story = {
  render: () => (
    <Accordion type="single" collapsible className="w-[32rem] max-w-full">
      <AccordionItem value="minimum">
        <AccordionTrigger>How many photos do I need?</AccordionTrigger>
        <AccordionContent>
          A book starts at 20 photos. You can add more in batches while you design.
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="proof">
        <AccordionTrigger>Will I see a proof before printing?</AccordionTrigger>
        <AccordionContent>
          Yes. Every order includes a page-by-page proof with a comment thread.
        </AccordionContent>
      </AccordionItem>
      <AccordionItem value="delivery">
        <AccordionTrigger>How long does delivery take?</AccordionTrigger>
        <AccordionContent>
          Printing and binding usually take 7–10 working days after approval.
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  ),
};
