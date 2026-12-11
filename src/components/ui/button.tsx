import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Loader2 } from "lucide-react"
import { cn } from "cn"
import { Slot } from "radix-ui"

/*
 * One button for the whole site.
 *   default (primary): green→blue brand gradient, soft inner highlight, gentle glow.
 *   secondary / outline: frosted glass (outline is the same look, kept so existing call sites read naturally).
 *   ghost, destructive, link: quiet actions.
 * Hover lifts 1px with a brighter glow; active presses down; keyboard focus gets a
 * clear ring; disabled dims; `loading` shows a spinner and blocks clicks.
 * The gradient uses darker brand tones so white text stays readable (≥4.5:1).
 */
const GLASS = [
  "border-black/10 bg-white/60 text-foreground shadow-[inset_0_1px_0_rgb(255_255_255/0.7),0_1px_2px_rgb(0_0_0/0.06)] backdrop-blur-md",
  "hover:border-black/15 hover:bg-white/85 hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.8),0_6px_16px_-8px_rgb(0_0_0/0.25)] aria-expanded:bg-white/85",
  "dark:border-white/12 dark:bg-white/[0.06] dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.08)] dark:hover:border-white/20 dark:hover:bg-white/[0.11]",
  "dark:hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.1),0_6px_18px_-8px_rgb(91_155_255/0.35)] dark:aria-expanded:bg-white/[0.11]",
].join(" ")

const buttonVariants = cva(
  [
    "group/button relative inline-flex shrink-0 items-center justify-center rounded-full border border-transparent bg-clip-padding",
    "font-heading text-sm font-medium tracking-[0.01em] whitespace-nowrap select-none outline-none",
    "transition-[transform,box-shadow,background-color,border-color,color,filter,opacity] duration-200 ease-out",
    "hover:-translate-y-px active:translate-y-px active:duration-75 motion-reduce:transform-none",
    "focus-visible:ring-[3px] focus-visible:ring-brand-blue/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
    "disabled:pointer-events-none disabled:opacity-50 aria-busy:pointer-events-none aria-busy:opacity-80",
    "aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20",
    "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  ].join(" "),
  {
    variants: {
      variant: {
        default: [
          "text-white [text-shadow:0_1px_0_rgb(0_0_0/0.15)]",
          "bg-[linear-gradient(135deg,#2a8a2b_0%,#1f7f76_48%,#1e6fe8_100%)]",
          "shadow-[inset_0_1px_0_rgb(255_255_255/0.28),0_1px_2px_rgb(0_0_0/0.12),0_6px_18px_-8px_rgb(30_111_232/0.55),0_4px_14px_-8px_rgb(108_203_74/0.5)]",
          "hover:brightness-[1.06] hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.34),0_1px_2px_rgb(0_0_0/0.12),0_10px_26px_-8px_rgb(30_111_232/0.7),0_6px_20px_-8px_rgb(108_203_74/0.65)]",
          "active:brightness-95 active:shadow-[inset_0_1px_2px_rgb(0_0_0/0.2),0_2px_8px_-4px_rgb(30_111_232/0.5)]",
        ].join(" "),
        secondary: GLASS,
        outline: GLASS,
        ghost:
          "text-foreground/85 hover:bg-foreground/[0.06] hover:text-foreground aria-expanded:bg-foreground/[0.06] dark:hover:bg-white/[0.08] hover:translate-y-0",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:ring-destructive/40 dark:bg-destructive/20 dark:hover:bg-destructive/30",
        link: "rounded-md text-brand-blue underline-offset-4 hover:translate-y-0 hover:underline dark:text-[#5B9BFF]",
      },
      size: {
        default: "h-9 gap-1.5 px-4 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        xs: "h-6 gap-1 px-2.5 text-xs [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1 px-3.5 text-[0.8rem] [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-11 gap-2 px-6 text-[0.95rem]",
        icon: "size-9",
        "icon-xs": "size-6 [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-8",
        "icon-lg": "size-11",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  loading = false,
  disabled,
  children,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
    /** Shows a spinner, sets aria-busy and blocks clicks. */
    loading?: boolean
  }) {
  const classes = cn(buttonVariants({ variant, size, className }))
  if (asChild) {
    return (
      <Slot.Root data-slot="button" data-variant={variant} data-size={size} className={classes} {...props}>
        {children}
      </Slot.Root>
    )
  }
  return (
    <button
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading && <Loader2 className="animate-spin" aria-hidden />}
      {children}
    </button>
  )
}

export { Button, buttonVariants }
