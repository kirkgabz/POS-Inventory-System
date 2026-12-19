import { useCallback, useEffect, useState } from 'react';
import { Check, LogIn, LogOut, Package, Pencil, Plus, Store as StoreIcon, Trash2, Users } from 'lucide-react';
import Modal from '../components/Modal';
import { useAuth } from '../context/AuthContext';
import { useStore } from '../context/StoreContext';
import { errorMessage, supabase } from '../lib/supabase';
import { confirmAction, failure, promptValue, success, toast } from '../lib/alerts';
import { initials } from '../lib/format';
import type { Profile, Store, StoreMember } from '../lib/types';

const validName = (v: string) => (!v.trim() ? 'Please enter a store name.' : v.trim().length > 60 ? 'Keep it under 60 characters.' : null);

/** Ask for a name and create the store. Resolves the new store, or null. */
async function addStore(ownerId: string | undefined): Promise<Store | null> {
  const name = await promptValue({
    title: 'Add a store',
    text: 'Each store has its own inventory, sales, payment accounts, receipt and time clock.',
    input: 'text',
    placeholder: 'e.g. Jen Store – Poblacion',
    confirmText: 'Add store',
    validate: validName,
  });
  if (!name) return null;
  const { data, error } = await supabase.from('stores').insert({ name: name.trim(), created_by: ownerId }).select().single();
  if (error) {
    failure('Could not add the store', errorMessage(error));
    return null;
  }
  return data as Store;
}

export default function StoresPage() {
  const { profile } = useAuth();
  const { stores, storeId, setStoreId, reload } = useStore();
  const [staff, setStaff] = useState<Profile[]>([]);
  const [members, setMembers] = useState<StoreMember[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [editing, setEditing] = useState<Store | null>(null);

  const load = useCallback(async () => {
    const [p, m] = await Promise.all([
      supabase.from('profiles').select('*').eq('role', 'staff').order('full_name'),
      supabase.from('store_members').select('store_id, user_id'),
    ]);
    setStaff((p.data as Profile[]) ?? []);
    setMembers((m.data as StoreMember[]) ?? []);
    const c = await Promise.all(
      stores.map(async (s) => {
        const { count } = await supabase.from('products').select('id', { count: 'exact', head: true }).eq('store_id', s.id);
        return [s.id, count ?? 0] as const;
      }),
    );
    setCounts(Object.fromEntries(c));
  }, [stores]);

  useEffect(() => {
    load();
  }, [load]);

  const create = async () => {
    const s = await addStore(profile?.id);
    if (!s) return;
    await reload();
    if (await confirmAction({ title: `${s.name} added`, text: 'Open it now to add its products, payment accounts and receipt details?', confirmText: 'Open store', cancelText: 'Stay here', icon: 'success' })) {
      setStoreId(s.id);
    }
  };

  const rename = async (s: Store) => {
    const name = await promptValue({ title: 'Rename store', input: 'text', value: s.name, confirmText: 'Save', validate: validName });
    if (!name || name.trim() === s.name) return;
    const { error } = await supabase.from('stores').update({ name: name.trim() }).eq('id', s.id);
    if (error) return failure('Could not rename', errorMessage(error));
    await reload();
    toast('Store renamed');
  };

  const remove = async (s: Store) => {
    if (stores.length <= 1) return failure('Keep at least one store', 'You can rename this store instead.');
    const { count: sales } = await supabase.from('sales').select('id', { count: 'exact', head: true }).eq('store_id', s.id);
    if ((counts[s.id] ?? 0) > 0 || (sales ?? 0) > 0) {
      return failure(
        'This store has records',
        `${s.name} still has ${counts[s.id] ?? 0} product(s) and ${sales ?? 0} sale(s). Only an empty store can be deleted, so its sales history is never lost.`,
      );
    }
    const ok = await confirmAction({
      title: `Delete ${s.name}?`,
      html: 'Its payment accounts, receipt details and staff assignments are removed too. This can’t be undone.',
      confirmText: 'Delete store',
      danger: true,
    });
    if (!ok) return;
    const { error } = await supabase.from('stores').delete().eq('id', s.id);
    if (error) return failure('Could not delete', errorMessage(error));
    await reload();
    success('Store deleted');
  };

  const staffOf = (id: string) => staff.filter((p) => members.some((m) => m.store_id === id && m.user_id === p.id));

  return (
    <div className="page narrow">
      <header className="page-head">
        <div>
          <span className="eyebrow">Store owner</span>
          <h1 className="display">Stores</h1>
        </div>
        <button className="btn btn-primary" onClick={create}>
          <Plus size={16} /> Add store
        </button>
      </header>
      <p className="muted">
        Each store keeps its own inventory, sales, payment accounts, receipt details and time clock. Switch stores from the sidebar. Staff only see the stores you
        assign them to.
      </p>

      <div className="store-list">
        {stores.map((s) => {
          const team = staffOf(s.id);
          const current = s.id === storeId;
          return (
            <section key={s.id} className={`card store-card row-in ${current ? 'current' : ''}`}>
              <div className="store-card-head">
                <span className="store-ico">
                  <StoreIcon size={20} strokeWidth={1.6} />
                </span>
                <div className="grow">
                  <h3 className="display">{s.name}</h3>
                  <div className="muted small row gap-sm wrap">
                    <span className="row gap-sm">
                      <Package size={13} /> {counts[s.id] ?? '…'} product{counts[s.id] === 1 ? '' : 's'}
                    </span>
                    <span>·</span>
                    <span className="row gap-sm">
                      <Users size={13} /> {team.length} staff
                    </span>
                  </div>
                </div>
                {current ? (
                  <span className="tag tag-dark">
                    <Check size={12} /> Open now
                  </span>
                ) : (
                  <button className="btn btn-ghost btn-sm" onClick={() => setStoreId(s.id)}>
                    <LogIn size={14} /> Open
                  </button>
                )}
              </div>

              <div className="store-team">
                {team.length === 0 ? (
                  <span className="muted small">No staff assigned yet.</span>
                ) : (
                  team.map((p) => (
                    <span key={p.id} className="store-chip" title={p.email ?? ''}>
                      <span className="avatar xs">{initials(p.full_name)}</span>
                      {p.full_name}
                    </span>
                  ))
                )}
              </div>

              <div className="row gap-sm store-actions">
                <button className="btn btn-ghost btn-xs" onClick={() => setEditing(s)}>
                  <Users size={13} /> Assign staff
                </button>
                <button className="btn btn-ghost btn-xs" onClick={() => rename(s)}>
                  <Pencil size={13} /> Rename
                </button>
                <span className="grow" />
                <button className="icon-btn danger" title="Delete store" onClick={() => remove(s)}>
                  <Trash2 size={15} />
                </button>
              </div>
            </section>
          );
        })}
      </div>

      <AssignStaff
        store={editing}
        staff={staff}
        members={members}
        onClose={() => setEditing(null)}
        onSaved={(next) => setMembers(next)}
      />
    </div>
  );
}

function AssignStaff({
  store,
  staff,
  members,
  onClose,
  onSaved,
}: {
  store: Store | null;
  staff: Profile[];
  members: StoreMember[];
  onClose: () => void;
  onSaved: (members: StoreMember[]) => void;
}) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (store) setPicked(new Set(members.filter((m) => m.store_id === store.id).map((m) => m.user_id)));
  }, [store, members]);

  const toggle = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const save = async () => {
    if (!store) return;
    const before = new Set(members.filter((m) => m.store_id === store.id).map((m) => m.user_id));
    const add = [...picked].filter((id) => !before.has(id));
    const drop = [...before].filter((id) => !picked.has(id));
    setBusy(true);
    try {
      if (add.length) {
        const { error } = await supabase.from('store_members').insert(add.map((user_id) => ({ store_id: store.id, user_id })));
        if (error) throw error;
      }
      if (drop.length) {
        const { error } = await supabase.from('store_members').delete().eq('store_id', store.id).in('user_id', drop);
        if (error) throw error;
      }
      onSaved([...members.filter((m) => m.store_id !== store.id), ...[...picked].map((user_id) => ({ store_id: store.id, user_id }))]);
      toast('Staff updated');
      onClose();
    } catch (err) {
      failure('Could not save', errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={!!store}
      onClose={onClose}
      title={<>Staff at <em>{store?.name}</em></>}
      subtitle="Ticked staff can open this store: sell, see its inventory and clock in there."
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn-primary" onClick={save} disabled={busy}>
            Save
          </button>
        </>
      }
    >
      {staff.length === 0 ? (
        <p className="muted small">No staff accounts yet. Invite staff from Staff &amp; Access.</p>
      ) : (
        <div className="assign-list">
          {staff.map((p) => (
            <label key={p.id} className={`assign-row ${picked.has(p.id) ? 'on' : ''}`}>
              <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
              <span className="avatar">{initials(p.full_name)}</span>
              <span className="grow">
                <strong>{p.full_name}</strong>
                <span className="muted small"> {p.is_active ? (p.email ?? '') : '· inactive'}</span>
              </span>
            </label>
          ))}
        </div>
      )}
    </Modal>
  );
}

/** Signed in, but there is no store to work in. */
export function NoStorePage() {
  const { profile, isAdmin, signOut } = useAuth();
  const { reload } = useStore();
  return (
    <div className="center-screen">
      <div className="card pending-card page-enter">
        <div className="pending-orb">
          <StoreIcon size={28} strokeWidth={1.4} />
        </div>
        <h1 className="display">{isAdmin ? 'Add your first store' : 'No store yet'}</h1>
        <p className="muted">
          {isAdmin
            ? 'Give your store a name to start adding inventory and selling.'
            : `Hi ${profile?.full_name?.split(' ')[0] || 'there'}, the store owner hasn't assigned you to a store yet. This page opens the register by itself once they do.`}
        </p>
        <div className="row gap center">
          {isAdmin && (
            <button
              className="btn btn-primary"
              onClick={async () => {
                if (await addStore(profile?.id)) await reload();
              }}
            >
              <Plus size={15} /> Add store
            </button>
          )}
          <button className="btn btn-ghost" onClick={signOut}>
            <LogOut size={15} /> Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
