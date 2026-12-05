import { redirect } from 'next/navigation';

/** This app is the private outreach dashboard: there is no public site here. */
export default function Home() {
  redirect('/admin');
}
