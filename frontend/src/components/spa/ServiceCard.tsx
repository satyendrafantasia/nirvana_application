import { useEffect, useRef } from 'react';
import { track } from '../../telemetry';
import Button from '../common/Button';
import { Service } from '../../types/spa';
import { responsiveImage } from '../../api/responsiveImage';
import { pexelsPhoto, treatmentPhotoId } from './treatmentPhotos';

interface ServiceCardProps {
  service: Service;
  onBook?: (service: Service) => void;
}

const ServiceCard = ({ service, onBook }: ServiceCardProps) => {
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!card.current || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { track('view_service'); observer.disconnect(); }
    });
    observer.observe(card.current);
    return () => observer.disconnect();
  }, [service.id]);
  const photo = responsiveImage(pexelsPhoto(treatmentPhotoId(service.name, String(service.id))), 600);
  const price = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: service.currency,
    // Whole rupees read as "₹2,000"; a price with paise keeps them.
    minimumFractionDigits: Number.isInteger(service.price) ? 0 : 2,
    maximumFractionDigits: Number.isInteger(service.price) ? 0 : 2
  }).format(service.price);
  return (
    <div ref={card} id={`treatment-${service.id}`} className="service-card scroll-mt-28">
      {/* An illustrative photo of the treatment, not of this spa. */}
      <div className="service-card-photo">
        <img {...photo} sizes="(min-width:1024px) 360px, (min-width:640px) 50vw, 100vw" alt="" loading="lazy" decoding="async" width="600" height="400" />
        <span className="service-card-duration">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="12" cy="12" r="8" /><path d="M12 7.5V12l3 2" />
          </svg>
          <span className="sr-only">Duration: </span>{service.durationMinutes} mins
        </span>
      </div>
      <div className="service-card-body">
        <h3 className="break-words text-lg font-semibold leading-snug tracking-tight text-primary-900">{service.name}</h3>
        {service.description && <p className="text-sm leading-relaxed text-slate-600">{service.description}</p>}
      </div>
      <div className="service-card-buy">
        <p className="text-xl font-semibold tracking-tight text-primary-900">{price}</p>
        {onBook && (
          <Button size="sm" pressFeedback className="shrink-0 !rounded-full px-5 py-2.5 shadow-[0_10px_20px_-10px_rgba(32,53,35,0.8)]"
            onClick={() => onBook(service)}>
            Book this service
          </Button>
        )}
      </div>
    </div>
  );
};

export default ServiceCard;
