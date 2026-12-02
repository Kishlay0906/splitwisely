import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef, type ButtonHTMLAttributes } from "react";
const styles = cva("btn", {
  variants: {
    variant: {
      default: "btn-primary",
      outline: "btn-outline",
      ghost: "btn-ghost",
    },
  },
  defaultVariants: { variant: "default" },
});
type Props = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof styles>;
export const Button = forwardRef<HTMLButtonElement, Props>(function Button(
  { variant, className = "", type = "button", ...props },
  ref,
) {
  return (
    <button
      type={type}
      ref={ref}
      className={styles({ variant, className })}
      {...props}
    />
  );
});
