import { Suspense } from 'react';
import { getLang } from '@/lib/auth';
import { SalesmanLogin } from './SalesmanLogin';

export const metadata = { title: 'Sign in · Bakery Trucks' };

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="S" />}>
      <Login />
    </Suspense>
  );
}

async function Login() {
  const lang = await getLang(); // reads the language cookie, so it runs at request time
  return <SalesmanLogin lang={lang} />;
}
