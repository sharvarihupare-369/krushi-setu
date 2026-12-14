import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import type { ComponentProps } from "react";
const variants = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg px-4 font-bold",
  { variants: { variant: { default: "primary", outline: "outlineBtn" } } },
);
export function Button({
  asChild,
  variant = "default",
  ...props
}: ComponentProps<"button"> & {
  asChild?: boolean;
  variant?: "default" | "outline";
}) {
  const Comp = asChild ? Slot : "button";
  return <Comp {...props} className={variants({ variant })} />;
}
