import { useQuery } from '@tanstack/react-query';
import { getSpaDetails } from '../../api/spaApi';

export function useBookingDates(spaId?: string) {
  const { data: spa } = useQuery({
    queryKey: ['spa', spaId],
    queryFn: () => getSpaDetails(spaId!),
    enabled: Boolean(spaId)
  });
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: spa?.timezone || 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
  const lastDay = new Date(today + 'T00:00:00Z');
  lastDay.setUTCDate(lastDay.getUTCDate() + Math.min(7, Math.max(1, spa?.maxAdvanceBookingDays || 7)) - 1);
  return { today, last: lastDay.toISOString().slice(0, 10) };
}
