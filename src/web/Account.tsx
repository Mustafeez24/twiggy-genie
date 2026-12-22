import React, { useEffect, useRef, useState } from 'react';
import { X, Check, Eye, EyeOff, LogOut } from 'lucide-react';
import { allergens, cities, diets, type Preferences } from '../preferences.js';
import { Mark } from './Art.js';
export type Mode = 'login' | 'signup' | 'profile';
export type Profile = Preferences & { demo: boolean };
export const defaults: Profile = {
  city: 'Bengaluru',
  budget: 500,
  diet: 'veg',
  allergens: ['peanut'],
  address: '',
  demo: true,
};
export const auth = (token: string) => ({ Authorization: 'Bearer ' + token });

export function Modal({
  title,
  children,
  close,
  locked = false,
  drawer = false,
}: {
  title: string;
  children: React.ReactNode;
  close: () => void;
  locked?: boolean;
  drawer?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      className={drawer ? 'drawer' : 'panel'}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!locked) close();
      }}
      onClick={(e) => {
        if (e.target === ref.current && !locked) close();
      }}
    >
      <div className="inside">
        <button className="icon close" type="button" aria-label="Close" disabled={locked} onClick={close}>
          <X />
        </button>
        {children}
      </div>
    </dialog>
  );
}

type Props = {
  mode: Mode;
  profile: Profile;
  token: string;
  change: (mode: Mode) => void;
  close: () => void;
  save: (token: string) => Promise<void>;
  logout: () => Promise<void>;
  demo: (p: Preferences) => Promise<string>;
};
export function Account({ mode, profile, token, change, close, save, logout, demo }: Props) {
  const login = mode === 'login',
    editing = mode === 'profile';
  const title = login ? 'Welcome back' : editing ? 'Delivery preferences' : 'Create an account';
  const [p, set] = useState<Preferences>(() =>
    editing
      ? {
          ...profile,
          address: profile.address.endsWith('(delivery location not provided)') ? '' : profile.address,
        }
      : { ...defaults, allergens: [] },
  );
  const [visible, reveal] = useState(false);
  const [error, setError] = useState('');
  const [waiting, wait] = useState(false);
  const toggle = (a: string) =>
    set({
      ...p,
      allergens: p.allergens.includes(a) ? p.allergens.filter((x) => x !== a) : [...p.allergens, a],
    });
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (waiting) return;
    const f = new FormData(e.currentTarget);
    const credentials = {
      email: String(f.get('email') ?? '').trim(),
      password: String(f.get('password') ?? ''),
    };
    const settings = {
      city: p.city,
      diet: p.diet,
      address: p.address.trim(),
      allergens: p.allergens,
      budget: p.budget,
    };
    wait(true);
    setError('');
    try {
      if (!editing && !login && new TextEncoder().encode(credentials.password).length > 72)
        throw new Error('Use a shorter password, up to 72 bytes.');
      if (!login && !settings.address && !profile.demo) throw new Error('Enter your delivery address.');
      if (!login && !editing && !settings.address) throw new Error('Enter a delivery address.');
      if (editing && !token) {
        await save(await demo(settings));
        return;
      }
      if (editing && !settings.address) settings.address = p.city + ' (delivery location not provided)';
      const response = await fetch(editing ? '/api/profile' : '/api/auth/' + mode, {
        method: editing ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json', ...(editing ? auth(token) : {}) },
        body: JSON.stringify(editing ? settings : login ? credentials : { ...credentials, ...settings }),
      });
      if (!response.ok) {
        if (response.status === 409 && !editing)
          throw new Error('This email already has an account. Sign in instead.');
        if (response.status === 401)
          throw new Error(login ? 'Check your email and password.' : 'Session expired. Sign in again.');
        if (response.status === 409) throw new Error('Wait for your last message to finish and try again.');
        throw new Error('Could not save those details. Check your entries and try again.');
      }
      const data = await response.json();
      await save(editing ? token : data.token);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Please try again.');
    } finally {
      wait(false);
    }
  }
  return (
    <Modal title={title} close={close} locked={waiting}>
      <Mark />
      <h2>{title}</h2>
      <p className="sub">
        {login
          ? 'Sign in to restore your cart and conversations.'
          : editing
            ? 'Changes apply to future searches and invalidate pending reviews.'
            : 'Save your preferences and return to your orders.'}
      </p>
      <form onSubmit={submit} className="accountForm">
        <fieldset disabled={waiting}>
          {!editing && (
            <>
              <label>
                Email
                <input
                  name="email"
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                  placeholder="you@example.com"
                />
              </label>
              <label>
                Password
                <span className="pwd">
                  <input
                    name="password"
                    required
                    type={visible ? 'text' : 'password'}
                    autoComplete={login ? 'current-password' : 'new-password'}
                    minLength={login ? 1 : 10}
                    placeholder={login ? 'Enter your password' : 'At least 10 characters'}
                  />
                  <button
                    type="button"
                    className="icon"
                    aria-label={visible ? 'Hide password' : 'Show password'}
                    onClick={() => reveal(!visible)}
                  >
                    {visible ? <EyeOff /> : <Eye />}
                  </button>
                </span>
              </label>
            </>
          )}
          {!login && (
            <>
              <div className="pair">
                <label>
                  City
                  <select value={p.city} onChange={(e) => set({ ...p, city: e.target.value })}>
                    {cities.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Budget (₹)
                  <input
                    type="number"
                    min="1"
                    max="1000000"
                    required
                    value={p.budget || ''}
                    onChange={(e) => set({ ...p, budget: Number(e.target.value) })}
                  />
                </label>
              </div>
              <label>
                Delivery address
                <input
                  value={p.address}
                  required={!editing || !profile.demo}
                  onChange={(e) => set({ ...p, address: e.target.value })}
                  maxLength={180}
                  placeholder="Use a sample address for this demo"
                />
              </label>
              <label>
                Diet
                <select
                  value={p.diet}
                  onChange={(e) => set({ ...p, diet: e.target.value as Preferences['diet'] })}
                >
                  {Object.entries(diets).map(([id, name]) => (
                    <option value={id} key={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <div>
                <b>Allergens to avoid</b>
                <div className="allergens">
                  {Object.keys(allergens).map((a) => (
                    <button
                      type="button"
                      key={a}
                      aria-pressed={p.allergens.includes(a)}
                      onClick={() => toggle(a)}
                    >
                      {p.allergens.includes(a) && <Check size={14} />}
                      {allergens[a]}
                    </button>
                  ))}
                </div>
                <small>Based on menu labels. Cross-contact data is unavailable.</small>
              </div>
            </>
          )}
          {error && (
            <p className="notice" role="alert">
              {error}
            </p>
          )}
          <button className="primary" disabled={waiting}>
            {waiting ? 'Saving…' : login ? 'Sign in' : editing ? 'Save preferences' : 'Create account'}
          </button>
          {editing && token && (
            <button type="button" className="textBtn center" onClick={() => void logout()}>
              <LogOut size={16} />
              Sign out
            </button>
          )}
          {!editing && (
            <button
              type="button"
              className="textBtn center"
              onClick={() => change(login ? 'signup' : 'login')}
            >
              {login ? 'New here? Create an account' : 'Already registered? Sign in'}
            </button>
          )}
          {editing && profile.demo && (
            <button type="button" className="textBtn center" onClick={() => change('login')}>
              Sign in to a separate account
            </button>
          )}
        </fieldset>
      </form>
    </Modal>
  );
}
