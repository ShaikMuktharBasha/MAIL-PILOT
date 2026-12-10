import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Button({ className, variant = "default", type = "button", ...props }:
  ComponentProps<"button"> & { variant?: "default" | "outline" | "ghost" }) {
  return <button type={type} className={cn("button", variant, className)} {...props} />;
}
