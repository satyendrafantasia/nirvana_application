import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { getSpaServices, getSpaDetails } from '../../api/spaApi';
import { useBookingFlow } from '../../hooks/useBookingFlow';

export default function OfferBooking() {
  const {spaId = '', serviceId = ''} = useParams();
  const [params] = useSearchParams();
  const coupon = params.get('code')?.trim();
  const spa = useQuery({queryKey:['spa',spaId], queryFn:() => getSpaDetails(spaId)});
  const menu = useQuery({queryKey:['spa-services',spaId], queryFn:() => getSpaServices(spaId)});
  const service = menu.data?.find(s => s.id === serviceId);
  const {setSpa, setService} = useBookingFlow();
  const navigate = useNavigate();
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !spa.data || !service || !coupon || coupon.length > 64) return;
    started.current = true;
    setSpa(spaId, spa.data.name);
    setService(service, coupon);
    navigate('/booking', {replace:true});
  }, [coupon, navigate, service, setService, setSpa, spa.data, spaId]);
  if (menu.isPending || spa.isPending || (spa.data && service && coupon && coupon.length <= 64)) return <p className="p-8" role="status">Opening your treatment…</p>;
  return <p className="p-8">If this treatment is unavailable, <Link className="underline" to="/offers">browse current offers</Link>.</p>;
}
