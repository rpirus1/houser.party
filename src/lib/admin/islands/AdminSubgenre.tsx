import { useEffect, useState } from 'react';
import CurateSubgenre from '../../../islands/CurateSubgenre';
import { CANDIDATES_ADDED_EVENT } from '../../../islands/admin/FindCandidatesPanel';

/**
 * `/admin/<slug>/`: one subgenre's tracks, every change is saved at once as a commit on the
 * curation branch (P-01b). The Find-candidates panel (P-01d) tells it when a run added tracks.
 */
export default function AdminSubgenre({ slug }: { slug: string }) {
  const [refreshKey, setRefreshKey] = useState(0);
  useEffect(() => {
    const onAdded = () => setRefreshKey((k) => k + 1);
    window.addEventListener(CANDIDATES_ADDED_EVENT, onAdded);
    return () => window.removeEventListener(CANDIDATES_ADDED_EVENT, onAdded);
  }, []);
  return (
    <CurateSubgenre
      slug={slug}
      apiBase="/api/admin/curate"
      pageBase="/admin"
      refreshKey={refreshKey}
    />
  );
}
