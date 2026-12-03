import CurateSubgenre from '../../../islands/CurateSubgenre';

/** `/admin/<slug>/`: one subgenre's tracks, view and play only until saving arrives (P-01b). */
export default function AdminSubgenre({ slug }: { slug: string }) {
  return <CurateSubgenre slug={slug} apiBase="/api/admin/curate" pageBase="/admin" readOnly />;
}
