"use client";

import { useFormStatus } from "react-dom";

export default function SubmitButton({
  children, className = "btn-primary", confirmText, name, value,
}: { children: React.ReactNode; className?: string; confirmText?: string; name?: string; value?: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      name={name}
      value={value}
      disabled={pending}
      className={className}
      onClick={(e) => {
        if (confirmText && !window.confirm(confirmText)) e.preventDefault();
      }}
    >
      {pending ? "…" : children}
    </button>
  );
}
