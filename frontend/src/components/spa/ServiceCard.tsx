import { useEffect, useRef } from 'react';
import { track } from '../../telemetry';
import Button from '../common/Button';
import { Service } from '../../types/spa';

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
  return (
    <div ref={card} className="service-card">
      <div className="min-w-0 space-y-2">
        <h3 className="break-words text-lg font-semibold leading-snug tracking-tight text-primary-900">{service.name}</h3>
        {service.description && <p className="text-sm leading-relaxed text-slate-600">{service.description}</p>}
        <p className="inline-flex items-center gap-1.5 rounded-full bg-primary-50 px-2.5 py-1 text-xs font-semibold text-primary-700">
          <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="12" cy="12" r="8" /><path d="M12 7.5V12l3 2" />
          </svg>
          Duration: {service.durationMinutes} mins
        </p>
      </div>
      <div className="service-card-buy">
        <p className="text-xl font-semibold tracking-tight text-primary-900">
          {new Intl.NumberFormat('en-IN', { style: 'currency', currency: service.currency }).format(
            service.price
          )}
        </p>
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
