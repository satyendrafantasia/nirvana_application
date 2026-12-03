import { pexelsPhoto } from '../spa/treatmentPhotos';

export type Feature = { title: string; text: string; photo: number };

/**
 * A dark band of numbered cards, each with a photo. "why" cards sit on their photo, for a short
 * list of reasons to choose a place; "tips" cards show the photo above a large number.
 */
export default function FeatureBand({ id, eyebrow, title, intro, items, variant = 'why' }: {
  id: string;
  eyebrow: string;
  title: string;
  intro?: string;
  items: Feature[];
  variant?: 'why' | 'tips';
}) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="feature-band" data-variant={variant}>
      <p className="feature-band-eyebrow"><span aria-hidden="true" /> {eyebrow}</p>
      <h2 id={`${id}-heading`}>{title}</h2>
      {intro && <p className="feature-band-intro">{intro}</p>}
      <ol className="feature-band-grid" data-count={items.length}>
        {items.map((item, i) => (
          <li key={item.title} className="feature-card">
            <img
              src={pexelsPhoto(item.photo, 600)}
              srcSet={`${pexelsPhoto(item.photo, 400)} 400w, ${pexelsPhoto(item.photo, 800)} 800w`}
              sizes="(min-width:1024px) 380px, (min-width:640px) 50vw, 100vw"
              alt=""
              loading="lazy"
              decoding="async"
              className="feature-card-photo"
            />
            <div className="feature-card-body">
              <span className="feature-card-num" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
