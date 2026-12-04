import CurateSubgenre from '../../../islands/CurateSubgenre';

/** `/admin/<slug>/`: one subgenre's tracks, every change is saved at once as a commit on the curation branch (P-01b). */
export default function AdminSubgenre({ slug }: { slug: string }) {
  return <CurateSubgenre slug={slug} apiBase="/api/admin/curate" pageBase="/admin" />;
}
