import CurateIndex from '../../../islands/CurateIndex';

/** `/admin/`: the curation overview, read from the hosted API (P-01a). */
export default function AdminIndex() {
  return <CurateIndex apiBase="/api/admin/curate" pageBase="/admin" />;
}
