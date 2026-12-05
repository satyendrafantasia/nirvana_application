import { useEffect } from 'react';
import { trackSearch } from '../../telemetry';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { lastSearchPath, type FromResults } from '../SpaSearch/lastSearch';
import { enquiryLink, ShareStorefront, storefrontPath } from '../../components/spa/StorefrontLinks';
import Button from '../../components/common/Button';
import { isAxiosError } from 'axios';
import client from '../../api/client';
import { getSpaDetails } from '../../api/spaApi';
import Spinner from '../../components/common/Spinner';
import SpaInformation from '../../components/spa/SpaInformation';
import SpaWebsiteDetails from '../../components/spa/SpaWebsiteDetails';
import SpaProfile, { type SpaProfileProps } from '../../components/spa/SpaProfile';
import { Spa } from '../../types/spa';
import { GoogleListingReviews } from './GoogleListingMedia';
import SpaPhotoCarousel from '../../components/spa/SpaPhotoCarousel';
import SpaGallery from '../../components/spa/SpaGallery';
import FeatureBand from '../../components/common/FeatureBand';
import { spaHighlights, VISIT_TIPS } from '../../components/spa/spaHighlights';
import { getSpaServices } from '../../api/spaApi';
import SaveSpaButton from '../../components/spa/SaveSpaButton';
import ReportReview from '../../components/reviews/ReportReview';

type GuestReview = {
  id: number;
  rating: number;
  title: string;
  text: string;
  createdAt?: string;
  reviewerName?: string;
  replyText?: string;
};
const safeUrl = (url?: string) => (url && /^https?:\/\//i.test(url) ? url : undefined);

/** A Nirvana spa's own record, shaped for the spa page. */
export function spaProfile(spa: Spa): Omit<SpaProfileProps, 'media' | 'back' | 'reviewsTitle'> {
  const mapQuery =
    spa.latitude != null && spa.longitude != null
      ? `${spa.latitude},${spa.longitude}`
      : [spa.name, spa.address].filter(Boolean).join(', ');
  return {
    name: spa.name,
    address: spa.address,
    rating: spa.rating,
    reviewCount: spa.reviewCount,
    about: spa.description,
    hours: spa.openTimeLocal
      ? [
          `${spa.workingDays?.join(', ') || 'Every day'} · ${spa.openTimeLocal} – ${spa.closeTimeLocal || ''} ${spa.timezone || ''}`.trim()
        ]
      : undefined,
    phone: spa.phone,
    website: safeUrl(spa.websiteUrl),
    email: spa.email,
    amenities: spa.amenities,
    spaId: spa.id,
    publicTherapists: spa.publicTherapists ?? [],
    therapistTypesAvailable: spa.therapistTypesAvailable,
    mapQuery,
    googlePlaceId: spa.googlePlaceId,
    mapUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}${
      spa.googlePlaceId ? `&query_place_id=${encodeURIComponent(spa.googlePlaceId)}` : ''
    }`
  };
}

/** Why choose this spa, from its own details and menu (the menu query is shared with Services). */
function SpaHighlights({ spa }: { spa: Spa }) {
  const services = useQuery({ queryKey: ['spa-services', spa.id], queryFn: () => getSpaServices(spa.id) });
  const items = spaHighlights(spa, services.data);
  // Too few reasons reads as filler, so a spa with little on its page shows none.
  if (items.length < 3) return null;
  return <FeatureBand id="why-choose" eyebrow={'WHY CHOOSE ' + spa.name.toUpperCase()} title={`Why guests choose ${spa.name}`}
    intro="What this spa offers, from its own details on Nirvana." items={items} />;
}

type Storefront = {spaId: number; name: string; whatsappNumber: string | null};

const SpaDetails = ({ storefront }: { storefront?: Storefront }) => {
  const { spaId = '' } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const spa = useQuery({
    queryKey: ['spa', spaId],
    queryFn: () => getSpaDetails(spaId),
    enabled: Boolean(spaId),
    staleTime: 60_000
  });
  const reviews = useQuery({
    queryKey: ['reviews', spaId],
    queryFn: async () =>
      (await client.get<{ page: { content: GuestReview[] } }>(`/api/spas/${spaId}/reviews`)).data
        .page.content,
    enabled: Boolean(spaId)
  });


  useEffect(() => {
    if (spa.isSuccess) trackSearch('search_detail_view', location.state?.searchEntry);
  }, [spa.isSuccess, location.state?.searchEntry]);
  if (spa.isError)
    return (
      <p role="alert" className="p-10">
        Unable to load this spa. Please retry from search.
      </p>
    );
  if (!spa.data) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Spinner />
      </div>
    );
  }

  return (
    <SpaProfile
      {...spaProfile(spa.data)}
      back={(location.state as FromResults | null)?.fromResults
        ? { onClick: () => navigate(-1), label: 'Back to results' }
        : { to: lastSearchPath(), label: 'All spas' }}
      storefrontActions={<>
        <SaveSpaButton spaId={spaId} />
        {storefront && <>
        {enquiryLink(storefront.whatsappNumber, storefront.name) && <Button as="a" variant="secondary" href={enquiryLink(storefront.whatsappNumber, storefront.name)} target="_blank" rel="noopener noreferrer">Ask on WhatsApp</Button>}
        <ShareStorefront path={storefrontPath(spaId, storefront.name)}/>
        </>}
      </>}
      additionalReviews={spa.data.googleListingLinked && <GoogleListingReviews key={spaId} spaId={spaId} />}
      media={<SpaPhotoCarousel key={spaId} spaId={spaId} name={spa.data.name} cover={spa.data.coverImage}
        images={spa.data.images || []} googleLinked={!!spa.data.googleListingLinked} eager arrowsVisible
        sizes="(min-width:768px) 560px, 100vw" className="h-72 rounded-2xl sm:h-96" />}
      // Only spas with photos of their own, or a Google listing to show photos from, get a gallery.
      gallery={(spa.data.coverImage || spa.data.images?.length || spa.data.googleListingLinked) ? <SpaGallery key={spaId} spaId={spaId} name={spa.data.name} cover={spa.data.coverImage}
        images={spa.data.images || []} googleLinked={!!spa.data.googleListingLinked} /> : undefined}
      highlights={<SpaHighlights spa={spa.data} />}
      visitTips={<FeatureBand id="visit-tips" variant="tips" eyebrow="BEFORE & AFTER YOUR VISIT"
        title="Simple ways to enjoy your visit" items={VISIT_TIPS} />}
      reviewsTitle="Guest reviews"
      reviewsState={reviews.isLoading ? 'loading' : reviews.isError ? 'error' : undefined}
      reviews={reviews.data?.map((r) => ({
        id: String(r.id),
        author: <span>{r.reviewerName ? `${r.reviewerName} · ` : ''}Verified guest</span>,
        rating: r.rating,
        title: r.title,
        text: r.text,
        when: r.createdAt ? new Date(r.createdAt).toLocaleDateString() : undefined,
        reply: r.replyText,
        actions: <ReportReview reviewId={r.id} />
      }))}
    >
      <SpaWebsiteDetails key={spaId} spaId={spaId} ownPhone={spa.data.phone} ownEmail={spa.data.email} />
      <SpaInformation />
    </SpaProfile>
  );
};

export function ClaimedStorefront() {
  const {spaId = ''} = useParams();
  const storefront = useQuery({queryKey: ['public-storefront', spaId], retry: false,
    queryFn: async () => (await client.get<Storefront>(`/api/spas/${encodeURIComponent(spaId)}/storefront`)).data});
  if (storefront.isError) {
    const missing = isAxiosError(storefront.error) && storefront.error.response?.status === 404;
    return <section className="mx-auto max-w-xl p-8 space-y-3"><h1>{missing ? 'Storefront unavailable' : 'Could not load storefront'}</h1>
      {!missing && <Button onClick={() => void storefront.refetch()}>Try again</Button>} <Link className="underline" to="/spas">Browse spas</Link></section>;
  }
  return storefront.data ? <SpaDetails storefront={storefront.data}/> : <Spinner/>;
}

export default SpaDetails;
