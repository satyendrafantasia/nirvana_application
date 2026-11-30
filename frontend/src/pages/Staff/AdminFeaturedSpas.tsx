import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import client, { errorMessage } from '../../api/client';
import { searchSpasPage } from '../../api/spaApi';
import { useSearchOptions } from '../../components/spa/CatalogueSearch';
import Button from '../../components/common/Button';
import Input from '../../components/common/Input';
import type { Spa } from '../../types/spa';

export default function AdminFeaturedSpas() {
  const [cityInput, setCityInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [filter, setFilter] = useState({ city: '', spaName: '' });
  const [page, setPage] = useState(0);
  const options = useSearchOptions();
  const cache = useQueryClient();
  const rows = useQuery({ queryKey: ['admin-featured-spas', filter, page], enabled: !!filter.city,
    queryFn: () => searchSpasPage({ ...filter, page, size: 20, sort: 'featured' }) });
  const update = useMutation({
    mutationFn: (spa: Spa) => client.put(`/api/admin/featured-spas/${spa.id}`, { city: spa.city, featured: !spa.featured }),
    onSuccess: async () => {
      await Promise.all(['admin-featured-spas', 'featured-spas', 'spas'].map(key => cache.invalidateQueries({ queryKey: [key] })));
    }
  });
  return <main className="mx-auto max-w-4xl space-y-6 p-6">
    <h1 className="text-3xl font-bold">Featured spas</h1>
    <p>Choose which spas appear on the homepage for their city. Featured spas appear first in this list.</p>
    <form className="card grid items-end gap-3 p-5 sm:grid-cols-[1fr_1fr_auto]" onSubmit={e => {
      e.preventDefault(); if (!cityInput.trim()) return;
      setFilter({ city: cityInput.trim(), spaName: nameInput.trim() }); setPage(0); update.reset();
    }}>
      <Input label="City" required maxLength={100} list="admin-feature-cities" value={cityInput} onChange={e => setCityInput(e.target.value)} />
      <datalist id="admin-feature-cities">{Array.isArray(options.data?.cities) && options.data.cities.map(c => <option key={c.name} value={c.name} />)}</datalist>
      <Input label="Spa name (optional)" value={nameInput} onChange={e => setNameInput(e.target.value)} />
      <Button type="submit">Find spas</Button>
    </form>
    {update.isError && <p role="alert">{errorMessage(update.error)}</p>}
    {update.isSuccess && <p role="status">Featured selection updated.</p>}
    {filter.city && <section aria-label={'Spas in ' + filter.city} className="space-y-3">
      <h2 className="text-xl font-semibold">Spas in {filter.city}</h2>
      {rows.isLoading && <p role="status">Loading spas…</p>}
      {rows.isError && <p role="alert">{errorMessage(rows.error)} <button className="underline" onClick={() => void rows.refetch()}>Retry</button></p>}
      {rows.data?.total === 0 && <p>No live spas match this search.</p>}
      {rows.data?.spas.map(spa => <div key={spa.id} className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div><h3 className="font-semibold">{spa.name}</h3><p className="text-sm">{[spa.area, spa.city].filter(Boolean).join(' · ')}</p></div>
        <Button type="button" variant={spa.featured ? 'secondary' : 'primary'} disabled={update.isPending}
          aria-label={(spa.featured ? 'Remove feature from ' : 'Feature ') + spa.name} onClick={() => update.mutate(spa)}>
          {spa.featured ? 'Remove from featured' : 'Mark as featured'}
        </Button>
      </div>)}
      {rows.data && rows.data.totalPages > 1 && <div className="flex items-center gap-4">
        <Button disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
        <span>Page {page + 1} of {rows.data.totalPages}</span>
        <Button disabled={page + 1 >= rows.data.totalPages} onClick={() => setPage(page + 1)}>Next</Button>
      </div>}
    </section>}
  </main>;
}
