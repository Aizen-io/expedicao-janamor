"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, KeyRound, Plus, RefreshCw, ShieldCheck, Trash2, UserRound, Users } from "lucide-react";
import { PasswordResetModal } from "@/components/admin/password-reset-modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { Profile, UserRole } from "@/lib/types";
import { supabase } from "@/lib/supabase/client";
import { useAuth } from "@/providers/auth-provider";
import { useLanguage } from "@/providers/language-provider";

export function EmployeesPanel() {
  const { user } = useAuth();
  const { language, t } = useLanguage();
  const [employees, setEmployees] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newRole, setNewRole] = useState<UserRole>("employee");
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [resetTarget, setResetTarget] = useState<Profile | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Profile | null>(null);

  const adminFetch = useCallback(async (url: string, init?: RequestInit) => {
    const doRequest = async (token?: string) =>
      fetch(url, {
        ...init,
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...init?.headers,
        },
      });

    const { data } = await supabase!.auth.getSession();
    const response = await doRequest(data.session?.access_token);
    if (response.status !== 401) return response;

    const { data: refreshed } = await supabase!.auth.refreshSession();
    return doRequest(refreshed.session?.access_token);
  }, []);

  const loadEmployees = useCallback(async () => {
    try {
      const response = await adminFetch("/api/admin/employees");
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setEmployees(result.employees as Profile[]);
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Unable to load employees." });
    } finally {
      setLoading(false);
    }
  }, [adminFetch]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadEmployees(), 0);
    return () => window.clearTimeout(timer);
  }, [loadEmployees]);

  function generatePassword() {
    const values = crypto.getRandomValues(new Uint32Array(2));
    setPassword(`Jana-${values[0].toString(36)}-${values[1].toString(36)}!`);
    setCopiedPassword(false);
  }

  async function copyPassword() {
    try {
      await navigator.clipboard.writeText(password);
      setCopiedPassword(true);
      setNotice({ kind: "success", text: language === "pt" ? "Senha copiada." : "Password copied." });
    } catch {
      setNotice({ kind: "error", text: language === "pt" ? "Não foi possível copiar a senha." : "The password could not be copied." });
    }
  }

  async function createEmployee(event: React.FormEvent) {
    event.preventDefault();
    setBusy("create");
    setNotice(null);
    try {
      const response = await adminFetch("/api/admin/employees", {
        method: "POST",
        body: JSON.stringify({ fullName, email, password, role: newRole }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setFullName("");
      setEmail("");
      setPassword("");
      setNewRole("employee");
      setNotice({ kind: "success", text: language === "pt" ? "Funcionário criado e pronto para entrar." : "Employee created and ready to sign in." });
      await loadEmployees();
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Unable to create employee." });
    } finally {
      setBusy(null);
    }
  }

  async function changeRole(employee: Profile, role: UserRole) {
    setBusy(employee.id);
    setNotice(null);
    try {
      const response = await adminFetch("/api/admin/employees", {
        method: "PATCH",
        body: JSON.stringify({ id: employee.id, role }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      await loadEmployees();
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Unable to update employee." });
    } finally {
      setBusy(null);
    }
  }

  async function submitPasswordReset(employee: Profile, nextPassword: string) {
    setBusy(employee.id);
    setNotice(null);
    try {
      const response = await adminFetch("/api/admin/employees", {
        method: "PATCH",
        body: JSON.stringify({ id: employee.id, password: nextPassword }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setNotice({ kind: "success", text: language === "pt" ? "Senha temporária atualizada." : "Temporary password updated." });
      setResetTarget(null);
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Unable to update password." });
    } finally {
      setBusy(null);
    }
  }

  async function confirmDeleteEmployee() {
    if (!deleteTarget) return;
    const employee = deleteTarget;
    setBusy(employee.id);
    setNotice(null);
    try {
      const response = await adminFetch(`/api/admin/employees?id=${employee.id}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      await loadEmployees();
      setNotice({ kind: "success", text: language === "pt" ? "Conta removida." : "Account removed." });
      setDeleteTarget(null);
    } catch (error) {
      setNotice({ kind: "error", text: error instanceof Error ? error.message : "Unable to delete employee." });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="admin-module-grid employee-management">
      <form className="panel admin-create-card" onSubmit={createEmployee}>
        <div className="panel-title"><span className="title-icon"><Plus size={20} /></span><div><h2>{language === "pt" ? "Criar funcionário" : "Create employee"}</h2><p>{language === "pt" ? "Crie o acesso que será usado para identificar cada solicitação." : "Create the login used to identify every request."}</p></div></div>
        <label className="field"><span>{language === "pt" ? "Nome completo" : "Full name"}</span><input value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Ex.: Gabi" minLength={2} required /></label>
        <label className="field"><span>E-mail</span><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="gabi@janamor.com.br" required /></label>
        <label className="field">
          <span>{language === "pt" ? "Função / Acesso" : "Role / Access"}</span>
          <select value={newRole} onChange={(event) => setNewRole(event.target.value as UserRole)}>
            <option value="employee">{language === "pt" ? "Funcionário" : "Employee"}</option>
            <option value="delivery">{language === "pt" ? "Entregador" : "Delivery driver"}</option>
            <option value="screen">{language === "pt" ? "Tela da loja (Painel)" : "Store screen (TV)"}</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <label className="field"><span>{language === "pt" ? "Senha temporária" : "Temporary password"}</span><span className="password-generate"><input value={password} onChange={(event) => { setPassword(event.target.value); setCopiedPassword(false); }} minLength={8} required /><button type="button" onClick={generatePassword}><RefreshCw size={15} />{language === "pt" ? "Gerar" : "Generate"}</button></span></label>
        {password && <button className="copy-password" type="button" onClick={() => void copyPassword()}><Copy size={14} />{copiedPassword ? (language === "pt" ? "Senha copiada!" : "Password copied!") : (language === "pt" ? "Copiar senha" : "Copy password")}</button>}
        <button className="primary-button" type="submit" disabled={busy !== null}><Plus size={17} />{busy === "create" ? (language === "pt" ? "Criando..." : "Creating...") : (language === "pt" ? "Criar funcionário" : "Create employee")}</button>
      </form>

      <section className="panel employee-list-panel">
        <div className="module-heading"><div><span className="title-icon"><Users size={20} /></span><div><h2>{language === "pt" ? "Equipe e acessos" : "Team and access"}</h2><p>{employees.length} {language === "pt" ? "usuários cadastrados" : "registered users"}</p></div></div></div>
        {notice && <div className={`admin-notice ${notice.kind}`}>{notice.text}</div>}
        {loading ? (
          <div className="skeleton-list" aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <div className="skeleton-list-row" key={i}>
                <div className="skeleton-circle" />
                <div style={{ flex: 1 }}>
                  <div className="skeleton-line" style={{ width: "45%", height: 14 }} />
                  <div className="skeleton-line" style={{ width: "65%", height: 12, marginTop: 6 }} />
                </div>
                <div className="skeleton-line" style={{ width: 90, height: 32 }} />
              </div>
            ))}
          </div>
        ) : (
          <div className="employees-list">
            {employees.map((employee) => (
              <article className="employee-row" key={employee.id}>
                <span className="avatar">{employee.full_name.slice(0, 2).toUpperCase()}</span>
                <span className="employee-identity"><strong>{employee.full_name}</strong><small>{employee.email}</small></span>
                <span className={`role-badge ${employee.role}`}><ShieldCheck size={13} />{employee.role === "admin" ? "Admin" : employee.role === "delivery" ? (language === "pt" ? "Entregador" : "Delivery") : employee.role === "screen" ? (language === "pt" ? "Tela da loja" : "Store screen") : (language === "pt" ? "Funcionário" : "Employee")}</span>
                <div className="employee-row-actions">
                  <select aria-label={language === "pt" ? `Função de ${employee.full_name}` : `${employee.full_name}'s role`} value={employee.role} disabled={busy === employee.id || employee.id === user?.id} onChange={(event) => void changeRole(employee, event.target.value as UserRole)}><option value="employee">{language === "pt" ? "Funcionário" : "Employee"}</option><option value="delivery">{language === "pt" ? "Entregador" : "Delivery"}</option><option value="screen">{language === "pt" ? "Tela da loja" : "Store screen"}</option><option value="admin">Admin</option></select>
                  <button className="employee-action" type="button" disabled={busy === employee.id} onClick={() => setResetTarget(employee)} aria-label={language === "pt" ? `Alterar senha de ${employee.full_name}` : `Change ${employee.full_name}'s password`} title={language === "pt" ? "Alterar senha" : "Change password"}><KeyRound size={16} /></button>
                  <button className="employee-action danger" type="button" disabled={busy === employee.id || employee.id === user?.id} onClick={() => setDeleteTarget(employee)} aria-label={language === "pt" ? `Excluir ${employee.full_name}` : `Delete ${employee.full_name}`} title={language === "pt" ? "Excluir" : "Delete"}><Trash2 size={16} /></button>
                </div>
              </article>
            ))}
            {employees.length === 0 && <div className="empty-state"><UserRound size={30} /><p>{language === "pt" ? "Nenhum funcionário cadastrado." : "No employees registered."}</p></div>}
          </div>
        )}
      </section>

      <PasswordResetModal
        employee={resetTarget}
        busy={Boolean(resetTarget && busy === resetTarget.id)}
        onClose={() => setResetTarget(null)}
        onSubmit={submitPasswordReset}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={language === "pt" ? "Excluir conta" : "Delete account"}
        description={
          deleteTarget
            ? language === "pt"
              ? `Excluir a conta de ${deleteTarget.full_name} (${deleteTarget.email})? O histórico de solicitações será preservado.`
              : `Delete ${deleteTarget.full_name}'s account (${deleteTarget.email})? Past request history will be preserved.`
            : ""
        }
        confirmLabel={t("delete")}
        cancelLabel={t("cancel")}
        tone="danger"
        busy={Boolean(deleteTarget && busy === deleteTarget.id)}
        onConfirm={confirmDeleteEmployee}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
