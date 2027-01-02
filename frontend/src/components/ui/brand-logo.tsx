import Image from "next/image";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  size?: number;
  className?: string;
  priority?: boolean;
}

export function BrandLogo({ size = 40, className, priority = false }: BrandLogoProps) {
  return (
    <div
      className={cn(
        "relative shrink-0 flex items-center justify-center rounded-xl bg-white border border-slate-200/80 shadow-xs overflow-hidden p-1",
        className
      )}
      style={{ width: size, height: size }}
    >
      <Image
        src="/logo.png"
        alt="VibeQuiz logo"
        width={size}
        height={size}
        priority={priority}
        className="w-full h-full object-contain"
      />
    </div>
  );
}
