import React from 'react';
import {
  ShoppingBag,
  Minus,
  Plus,
  Trash2,
  ArrowRight,
  Clock3,
  Store,
  Leaf,
  Wallet,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { Bag } from './Art.js';
import { allergens, diets } from '../preferences.js';
import type { Profile } from './Account.js';

export type CartData = {
  lines: { dish_id: string; name: string; quantity: number; line_total: number }[];
  restaurant_name: string;
  total: number;
  eta_minutes: number;
};
export function Cart({
  cart,
  disabled,
  review,
  send,
}: {
  cart: CartData | null;
  disabled: boolean;
  review: boolean;
  send: (s: string) => void;
}) {
  const count = cart?.lines.reduce((n, l) => n + l.quantity, 0) ?? 0;
  return (
    <div className="cart card">
      <h2>
        <ShoppingBag className="accent" size={22} /> Your cart <span className="count">{count}</span>
      </h2>
      {!cart?.lines.length ? (
        <div className="empty">
          <Bag />
          <strong>Your cart is empty</strong>
          <p>
            Ask Genie for a recommendation
            <br />
            or pick a dish to get started.
          </p>
        </div>
      ) : (
        <>
          <div className="store">
            <Store size={16} />
            {cart.restaurant_name}
          </div>
          {cart.lines.map((l) => (
            <div className="cartline" key={l.dish_id}>
              <div>
                <b>{l.name}</b>
                <b>₹{l.line_total}</b>
              </div>
              <div>
                <div className="stepper">
                  <button
                    disabled={disabled}
                    aria-label={'Decrease ' + l.name}
                    onClick={() =>
                      send(
                        l.quantity === 1
                          ? 'Remove ' + l.dish_id
                          : 'Set ' + l.dish_id + ' to ' + (l.quantity - 1),
                      )
                    }
                  >
                    <Minus size={14} />
                  </button>
                  <strong>{l.quantity}</strong>
                  <button
                    disabled={disabled || l.quantity === 20}
                    aria-label={'Increase ' + l.name}
                    onClick={() => send('Set ' + l.dish_id + ' to ' + (l.quantity + 1))}
                  >
                    <Plus size={14} />
                  </button>
                </div>
                <button
                  className="icon"
                  disabled={disabled}
                  aria-label={'Remove ' + l.name}
                  onClick={() => send('Remove ' + l.dish_id)}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ))}
          <div className="total">
            <strong>Total</strong>
            <strong>₹{cart.total}</strong>
          </div>
          <div className="eta">
            <Clock3 size={15} />
            {cart.eta_minutes} min estimated delivery
          </div>
          <button className="primary" disabled={disabled} onClick={() => send('Review order')}>
            {review ? 'See review in chat' : 'Review order'} <ArrowRight size={17} />
          </button>
        </>
      )}
    </div>
  );
}
export function Settings({
  profile,
  edit,
  disabled,
}: {
  profile: Profile;
  edit: () => void;
  disabled: boolean;
}) {
  return (
    <section className="preferences card">
      <h2>
        <SlidersHorizontal size={19} /> Preferences{' '}
        <button className="textBtn" disabled={disabled} onClick={edit}>
          Edit
        </button>
      </h2>
      <dl>
        <div>
          <dt>
            <Leaf /> Diet
          </dt>
          <dd>{diets[profile.diet]}</dd>
        </div>
        <div>
          <dt>
            <ShieldCheck /> Avoid
          </dt>
          <dd>{profile.allergens.map((a) => allergens[a] ?? a).join(', ') || 'None selected'}</dd>
        </div>
        <div>
          <dt>
            <Wallet /> Budget
          </dt>
          <dd>₹{profile.budget}</dd>
        </div>
      </dl>
    </section>
  );
}
