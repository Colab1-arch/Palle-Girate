import { useState } from 'react';
import { Alert } from '../../../components/Alert';
import { Button } from '../../../components/Button';
import { ConfirmDialog } from '../../../components/ConfirmDialog';
import { Loading } from '../../../components/Loading';
import { Modal } from '../../../components/Modal';
import { TextField } from '../../../components/fields';
import { api } from '../../../lib/api';
import { useRefreshStaff, useStaffAccounts } from '../../../lib/staffQueries';
import type { StaffAccount } from '../../../lib/staffTypes';
import { useStaffT } from '../../../lib/useStaffT';
import { TemporaryPasswordDialog, TemporaryPasswordShown } from '../customer/TemporaryPasswordDialog';

/** Come nel server: 3-32 caratteri tra lettere minuscole, numeri, punto, trattino e underscore. */
const LOGIN = /^[a-z0-9._-]{3,32}$/;

/**
 * «Nuovo account»: chiede il nome utente, crea l'account e mostra la password temporanea una sola volta.
 * La password resta solo nello stato di questo componente (niente cache delle query, niente archivio del browser).
 */
function NewAccountDialog({ onClose }: { onClose: () => void }) {
  const { t, errorText } = useStaffT();
  const refresh = useRefreshStaff();
  const [login, setLogin] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);

  async function create() {
    const name = login.trim().toLowerCase();
    if (!LOGIN.test(name)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setError(null);
    setBusy(true);
    try {
      const result = await api.post<{ temporaryPassword: string }>('/api/admin/staff', { login: name });
      setPassword(result.temporaryPassword);
      void refresh();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  if (password !== null) return <TemporaryPasswordShown password={password} onClose={onClose} />;

  return (
    <Modal title={t('accounts.newTitle')} onClose={onClose}>
      <p>{t('accounts.newText')}</p>
      <form
        className="flex flex-col gap-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <TextField
          label={t('accounts.login')}
          hint={t('accounts.loginHint')}
          value={login}
          maxLength={32}
          autoComplete="off"
          autoCapitalize="none"
          error={invalid ? t('form.invalid') : undefined}
          onChange={(event) => { setLogin(event.target.value); }}
        />
        {error ? <Alert>{error}</Alert> : null}
        <div className="flex flex-col gap-2 sm:flex-row-reverse">
          <Button type="submit" disabled={busy}>
            {busy ? t('common.wait') : t('accounts.create')}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('accounts.cancel')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

type Dialog =
  | { kind: 'new' }
  | { kind: 'disable' | 'enable' | 'password'; account: StaffAccount }
  | null;

/** Account della reception (solo admin): elenco, nuovo account, disattiva/riattiva, nuova password temporanea. */
export function AccountsPage() {
  const { t, errorText } = useStaffT();
  const accounts = useStaffAccounts();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const closeDialog = () => { setDialog(null); };
  const open = (next: Dialog) => {
    setNotice(null);
    setDialog(next);
  };

  let body;
  if (accounts.isPending) {
    body = <Loading />;
  } else if (accounts.isError) {
    body = <Alert>{errorText(accounts.error)}</Alert>;
  } else if (accounts.data.length === 0) {
    body = <p>{t('accounts.empty')}</p>;
  } else {
    body = (
      <ul aria-label={t('accounts.list')} className="flex max-w-2xl flex-col gap-3">
        {accounts.data.map((account) => (
          <li key={account.id} className="flex flex-col gap-2 rounded-lg border-2 border-sage bg-white p-3">
            <p className="text-xl font-bold">{account.login}</p>
            <p className="font-semibold">{t(`accounts.status.${account.status}`)}</p>
            {account.mustChangePassword ? <p>{t('accounts.mustChange')}</p> : null}
            <div className="flex flex-wrap gap-2">
              {account.status === 'active' ? (
                <Button variant="secondary" aria-label={`${t('accounts.disable')} ${account.login}`} onClick={() => { open({ kind: 'disable', account }); }}>
                  {t('accounts.disable')}
                </Button>
              ) : (
                <Button variant="secondary" aria-label={`${t('accounts.enable')} ${account.login}`} onClick={() => { open({ kind: 'enable', account }); }}>
                  {t('accounts.enable')}
                </Button>
              )}
              <Button
                variant="secondary"
                aria-label={t('accounts.passwordFor', { login: account.login })}
                onClick={() => { open({ kind: 'password', account }); }}
              >
                {t('accounts.password')}
              </Button>
            </div>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <>
      <h2 className="text-2xl font-bold">{t('accounts.title')}</h2>
      {notice ? <Alert tone="info">{notice}</Alert> : null}
      <Button className="self-start" onClick={() => { open({ kind: 'new' }); }}>
        {t('accounts.new')}
      </Button>
      {body}

      {dialog?.kind === 'new' ? <NewAccountDialog onClose={closeDialog} /> : null}
      {dialog?.kind === 'disable' ? (
        <ConfirmDialog
          title={t('accounts.disableTitle')}
          confirmLabel={t('accounts.disableConfirm')}
          cancelLabel={t('accounts.back')}
          run={() => api.post(`/api/admin/staff/${dialog.account.id}/disable`)}
          onDone={() => {
            setDialog(null);
            setNotice(t('accounts.disabled', { login: dialog.account.login }));
          }}
          onClose={closeDialog}
        >
          <p>{t('accounts.disableText', { login: dialog.account.login })}</p>
        </ConfirmDialog>
      ) : null}
      {dialog?.kind === 'enable' ? (
        <ConfirmDialog
          title={t('accounts.enableTitle')}
          confirmLabel={t('accounts.enableConfirm')}
          cancelLabel={t('accounts.back')}
          run={() => api.post(`/api/admin/staff/${dialog.account.id}/enable`)}
          onDone={() => {
            setDialog(null);
            setNotice(t('accounts.enabled', { login: dialog.account.login }));
          }}
          onClose={closeDialog}
        >
          <p>{t('accounts.enableText', { login: dialog.account.login })}</p>
        </ConfirmDialog>
      ) : null}
      {dialog?.kind === 'password' ? (
        <TemporaryPasswordDialog
          endpoint={`/api/admin/staff/${dialog.account.id}/temporary-password`}
          text={t('accounts.passwordText', { login: dialog.account.login })}
          onClose={closeDialog}
        />
      ) : null}
    </>
  );
}
