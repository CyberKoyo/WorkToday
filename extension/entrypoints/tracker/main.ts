import '@/src/ui/page.css';
import { mountTracker } from '@/src/tracker/page';

// The banner's "Log application" link opens this page with ?title=… from the job page; the dashboard's Edit, ?edit=<id>.
mountTracker(new URLSearchParams(location.search));
