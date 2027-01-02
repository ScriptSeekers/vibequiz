import { BrandLogo } from "@/components/ui/brand-logo";

export default function GlobalLoading() {
  return (
    <div className="min-h-[50vh] flex flex-col items-center justify-center p-8 text-center space-y-4">
      <div className="relative">
        <BrandLogo size={48} className="rounded-2xl shadow-md animate-pulse" priority />
      </div>
      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">
        Loading Vibe Quiz...
      </p>
    </div>
  );
}
