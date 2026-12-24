"use client";

import { useRouter } from "next/navigation";

export function SchoolSwitcher({ current, schools }: { current: string; schools: { slug: string; name: string }[] }) {
  const router = useRouter();
  if (schools.length < 2) return null;
  return (
    <div className="mb-4 flex flex-col gap-1.5 px-2">
      <label htmlFor="school-switch" className="text-xs text-[#A5A39C]">School</label>
      <select
        id="school-switch"
        value={current}
        onChange={(e) => router.push(`/s/${e.target.value}/learn`)}
        className="rounded-lg border border-[#3A3D46] bg-[#23262E] p-2.5 text-sm text-paper"
      >
        {schools.map((s) => (
          <option key={s.slug} value={s.slug}>{s.name}</option>
        ))}
      </select>
    </div>
  );
}
