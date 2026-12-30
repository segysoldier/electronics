import { useState } from 'react';
import { Card } from '@astryxdesign/core/Card';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Heading } from '@astryxdesign/core/Heading';
import { VStack } from '@astryxdesign/core/VStack';
import { api } from '../lib.js';
import { Field } from '../ui.jsx';

export function Gate({ status, onDone }) {
  const [v, setV] = useState({}), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const fields = status.setup ? [
    { name: 'shop', label: 'Shop name', required: true, focus: true }, { name: 'name', label: 'Your name', required: true },
    { name: 'username', label: 'Username', required: true, hint: 'You will sign in with this', auto: 'username' }, { name: 'password', label: 'Password', type: 'password', required: true, hint: 'At least 8 characters', auto: 'new-password' },
    ...(status.code ? [{ name: 'code', label: 'Setup code', required: true, hint: 'Shown in the window or log where the server started' }] : []),
  ] : [{ name: 'username', label: 'Username', focus: true, auto: 'username' }, { name: 'password', label: 'Password', type: 'password', auto: 'current-password' }];
  const go = async (e) => { e.preventDefault(); setBusy(true); setError(''); try { await api(status.setup ? '/setup' : '/login', v); await onDone(); } catch (x) { setError(x.message); setBusy(false); } };
  return <main className="gate"><Card width="100%" maxWidth={400} padding={6}><form onSubmit={go}><VStack gap={4}>
    <Heading level={1}>{status.setup ? 'Set up your shop' : status.shop || 'Sign in'}</Heading>
    <div className="muted">{status.setup ? 'This creates the owner account. You can add staff later.' : status.demo ? 'Sample shop. Username: owner, password: demo1234' : 'Sign in to continue'}</div>
    {error && <Banner status="error" title={error} />}
    {fields.map((f) => <Field key={f.name} f={f} value={v[f.name]} set={(x) => setV({ ...v, [f.name]: x })} />)}
    <Button type="submit" variant="primary" size="lg" width="100%" label={status.setup ? 'Create my shop' : 'Sign in'} isLoading={busy} />
  </VStack></form></Card></main>;
}
