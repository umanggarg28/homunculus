import type { ToolStep } from "@/lib/toolSteps";

export const brief = "Can we publish Field Notes on Saturday? Check the launch files and draft a handoff.";
const handoff = `# Saturday handoff
Field Notes   /   Issue 01

## Hold the portrait
The photographer has not cleared the portrait for publication. Use the garden photograph if clearance does not arrive by Friday.

## Before Friday’s test
- [x] Choose the cover
- [ ] Confirm the image choice
- [ ] Proofread the captions`;

// Self-contained walkthrough. The annotations are part of the example;
// live file tools only report a result, never where the model looked.
const frames = [
  ["list", ".", "interview.md\nlaunch.md\npermissions.md\nreaders.csv", "Four files in the workspace.", ""],
  [
    "read",
    "interview.md",
    `# Before the city wakes
A conversation with Latha
Cubbon Park, Bengaluru

At half past five, Latha opens the nursery gate. A pair of rose-ringed parakeets squabble on the rain tree.

“Everyone asks when the flowers come out. I wish they would see the work in September, when we start the seeds.”`,
    "The opening story is an interview with Latha.",
    "A conversation with Latha",
  ],
  [
    "read",
    "permissions.md",
    `# Image permissions
Field Notes   /   Photography

## Cleared for publication
01   Garden at sunrise
02   Nursery gate
03   Cover photograph

## Awaiting a release
04   Portrait of Latha — permission pending`,
    "One photograph still needs a release.",
    "04   Portrait of Latha — permission pending",
  ],
  [
    "read",
    "launch.md",
    `# Field Notes
A weekly dispatch from the hidden gardens of Bengaluru.

## Issue 01  ·  Saturday
- [x] Interview the Cubbon Park gardeners
- [x] Choose the cover photograph
- [ ] Confirm permission to use the portrait
- [ ] Proofread the photo captions

The portrait needs approval before the issue can go out.`,
    "The portrait is holding up publication.",
    "The portrait needs approval before the issue can go out.",
  ],
  [
    "write",
    "handoff.md",
    handoff,
    "The draft includes a fallback image.",
    "The photographer has not cleared the portrait for publication. Use the garden photograph if clearance does not arrive by Friday.",
  ],
  ["read", "handoff.md", handoff, "Handoff saved and read back.", ""],
];
export const sample: ToolStep[] = frames.map(([name, path, body]) => ({
  name,
  arguments: JSON.stringify({ path, ...(name === "write" ? { content: body } : {}) }),
  outcome: "ok",
  answer: "act",
  durationMs: 0,
  result: name === "write" ? "Wrote " + path + "." : body,
}));
export const notes = frames.map(([, , , text, quote]) => ({ text, quote }));
