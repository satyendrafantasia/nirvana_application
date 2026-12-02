import type { MouseEventHandler } from 'react';
import type { PublicTherapistProfile } from '../../types/spa';

function categoryLabel(value?: string | null) {
  const label = value?.trim().replace(/[_\s-]+/g, ' ');
  if (!label) return 'Spa team';
  if (/^north ?east$/i.test(label)) return 'Northeast';
  return label.toLowerCase().replace(/\b\p{L}/gu, letter => letter.toUpperCase());
}

export default function SpaTherapists({ profiles, categories, onJump }: {
  profiles: PublicTherapistProfile[];
  categories: string[];
  onJump: MouseEventHandler<HTMLAnchorElement>;
}) {
  const groups = new Map<string, PublicTherapistProfile[]>();
  for (const category of categories) groups.set(categoryLabel(category), []);
  for (const profile of profiles) {
    const label = categoryLabel(profile.category);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label)!.push(profile);
  }
  if (!groups.size) {
    return <div className="flex items-start gap-4 rounded-2xl border border-[#dfe5d8] bg-[#f7f8f2] p-5">
      <span aria-hidden="true" className="h-14 w-14 shrink-0 rounded-xl bg-[url('/therapist-team.jpg')] bg-[length:300%_100%] bg-left" />
      <div>
        <p className="font-semibold text-[#203523]">Have a therapist preference?</p>
        <p className="mt-1 text-sm text-slate-600">This spa hasn’t published its therapist profiles yet. Ask the team about their experience with your preferred treatment.</p>
        <a href="#about" onClick={onJump} className="mt-2 inline-block text-sm font-semibold text-[#38523a] underline">About the spa</a>
      </div>
    </div>;
  }
  return <>
    <p className="max-w-2xl text-slate-600">From gentle pressure to a firmer touch, tell your therapist what feels right for you. Check availability when you choose a treatment and time.</p>
    <div className="grid gap-4 sm:grid-cols-2">
      {[...groups].sort(([a], [b]) => a.localeCompare(b)).map(([label, members], index) => {
        const named = members.filter(member => member.name);
        const anonymous = members.length - named.length;
        return <article key={label} className="rounded-2xl border border-[#dfe5d8] bg-white p-5">
          <div className="flex items-center gap-4">
            <span aria-hidden="true" className="h-14 w-14 shrink-0 rounded-xl bg-[#f1eee4]"
              style={{ backgroundImage: "url('/therapist-team.jpg')", backgroundSize: '300% 100%', backgroundPosition: `${index % 3 * 50}% center` }} />
            <h3 className="break-words text-xl font-semibold text-[#203523]">{label}</h3>
          </div>
          {named.length > 0 && <ul className="mt-4 divide-y divide-[#e6eadd]">
            {named.map((member, i) => <li key={i} className="space-y-1 py-2">
              <strong className="break-words text-[#203523]">{member.name}</strong>
              {member.experienceYears != null && member.experienceYears > 0 &&
                <p className="text-sm text-[#52634e]">{member.experienceYears} {member.experienceYears === 1 ? 'year' : 'years'} of experience</p>}
              {member.bio && <p className="whitespace-pre-line break-words text-sm leading-relaxed text-slate-600">{member.bio}</p>}
            </li>)}
          </ul>}
          {anonymous > 0 && <p className="mt-3 text-sm text-slate-600">{anonymous}{named.length ? ' more' : ''} {anonymous === 1 ? 'therapist' : 'therapists'}</p>}
        </article>;
      })}
    </div>
  </>;
}
