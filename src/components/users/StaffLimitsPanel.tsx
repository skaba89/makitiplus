import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { KeyRound, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { supabase } from "@/integrations/supabase/client";
import { useDemo } from "@/contexts/DemoContext";
import { useToast } from "@/hooks/use-toast";
import {
  STORE_STAFF_ROLES,
  type StoreStaffRole,
  assertNoPinMaterial,
  callStaffRpc,
  ensureStaffLimitsI18n,
  parseBasisPoints,
  parseIntegerAmount,
  parseSellerPin,
  staffErrorCode,
} from "@/lib/staffLimits";

ensureStaffLimitsI18n();

interface StaffUser {
  user_id: string;
  owner_name: string;
}

interface StoreOption {
  id: string;
  name: string;
}

interface StaffRow {
  user_id: string;
  role: StoreStaffRole;
  has_pin: boolean;
  max_discount_amount: number;
  max_discount_bps: number;
  can_cancel: boolean;
  can_refund: boolean;
}

interface AuditEntry {
  id: string;
  action: string;
  amount: number | null;
  created_at: string;
  target_user_id: string | null;
}

export function StaffLimitsPanel({
  organizationId,
  users,
}: {
  organizationId: string | null;
  users: StaffUser[];
}) {
  const { t } = useTranslation("staffLimits");
  const { toast } = useToast();
  const { blockMutation } = useDemo();
  const [stores, setStores] = useState<StoreOption[]>([]);
  const [storeId, setStoreId] = useState<string>("");
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [userId, setUserId] = useState<string>("");
  const [role, setRole] = useState<StoreStaffRole>("vendeur");
  const [ceiling, setCeiling] = useState("1000");
  const [bps, setBps] = useState("500");
  const [canCancel, setCanCancel] = useState(false);
  const [canRefund, setCanRefund] = useState(false);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);

  const loadStores = useCallback(async () => {
    if (!organizationId) {
      setStores([]);
      setStoreId("");
      return;
    }
    const { data, error } = await supabase
      .from("stores")
      .select("id, name")
      .eq("organization_id", organizationId)
      .eq("is_active", true)
      .order("name");
    if (error) {
      toast({ title: t("error"), description: error.message, variant: "destructive" });
      return;
    }
    const rows = (data ?? []) as StoreOption[];
    setStores(rows);
    setStoreId((current) => current || rows[0]?.id || "");
  }, [organizationId, t, toast]);

  const loadStaff = useCallback(async (nextStoreId: string) => {
    if (!organizationId || !nextStoreId) {
      setStaff([]);
      setAudit([]);
      return;
    }
    setLoading(true);
    try {
      const staffPayload = await callStaffRpc("list_store_staff", { p_store_id: nextStoreId }) as {
        staff?: StaffRow[];
      };
      const auditPayload = await callStaffRpc("list_staff_action_log", { p_store_id: nextStoreId }) as {
        entries?: AuditEntry[];
      };
      assertNoPinMaterial(staffPayload);
      assertNoPinMaterial(auditPayload);
      setStaff(staffPayload.staff ?? []);
      setAudit(auditPayload.entries ?? []);
    } catch (error) {
      const code = staffErrorCode(error instanceof Error ? error.message : "");
      toast({
        title: t("error"),
        description: code ? t(`errors.${code}`) : t("error"),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [organizationId, t, toast]);

  useEffect(() => {
    void loadStores();
  }, [loadStores]);

  useEffect(() => {
    if (storeId) void loadStaff(storeId);
  }, [storeId, loadStaff]);

  const run = async (fn: string, args: Record<string, unknown>, clearPin?: string) => {
    if (!organizationId || !storeId) return;
    if (blockMutation(t("title"))) return;
    setBusy(true);
    try {
      const data = await callStaffRpc(fn, args, clearPin);
      assertNoPinMaterial(data, clearPin);
      toast({ title: t("saved"), description: t("savedDetail") });
      setPin("");
      await loadStaff(storeId);
    } catch (error) {
      const code = staffErrorCode(error instanceof Error ? error.message : "");
      toast({
        title: t("error"),
        description: code ? t(`errors.${code}`) : t("error"),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const saveRole = () => {
    if (!organizationId || !storeId || !userId) return;
    void run("assign_store_staff_role", {
      p_organization_id: organizationId,
      p_store_id: storeId,
      p_user_id: userId,
      p_role: role,
    });
  };

  const saveCeiling = () => {
    if (!organizationId || !storeId) return;
    const amount = parseIntegerAmount(ceiling);
    const points = parseBasisPoints(bps);
    if (amount === null) {
      toast({ title: t("error"), description: t("amountInteger"), variant: "destructive" });
      return;
    }
    if (points === null) {
      toast({ title: t("error"), description: t("bpsInteger"), variant: "destructive" });
      return;
    }
    void run("set_store_role_limit", {
      p_organization_id: organizationId,
      p_store_id: storeId,
      p_role: role,
      p_max_discount_amount: amount,
      p_max_discount_bps: points,
      p_can_cancel: canCancel,
      p_can_refund: canRefund,
    });
  };

  const savePin = () => {
    if (!organizationId || !storeId || !userId) return;
    const parsed = parseSellerPin(pin);
    if (!parsed) {
      toast({ title: t("error"), description: t("pinFormat"), variant: "destructive" });
      return;
    }
    void run("set_store_seller_pin", {
      p_organization_id: organizationId,
      p_store_id: storeId,
      p_user_id: userId,
      p_pin: parsed,
    }, parsed);
  };

  if (!organizationId) {
    return <p className="text-sm text-muted-foreground">{t("noOrganization")}</p>;
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <KeyRound className="h-5 w-5" /> {t("title")}
          </CardTitle>
          <CardDescription>{t("description")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>{t("store")}</Label>
              <Select value={storeId} onValueChange={setStoreId}>
                <SelectTrigger data-testid="staff-store">
                  <SelectValue placeholder={t("chooseStore")} />
                </SelectTrigger>
                <SelectContent>
                  {stores.map((store) => (
                    <SelectItem key={store.id} value={store.id}>{store.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {stores.length === 0 && <p className="text-xs text-muted-foreground">{t("noStore")}</p>}
            </div>
            <div className="space-y-2">
              <Label>{t("user")}</Label>
              <Select value={userId} onValueChange={setUserId}>
                <SelectTrigger data-testid="staff-user">
                  <SelectValue placeholder={t("chooseUser")} />
                </SelectTrigger>
                <SelectContent>
                  {users.map((user) => (
                    <SelectItem key={user.user_id} value={user.user_id}>{user.owner_name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>{t("role")}</Label>
              <Select value={role} onValueChange={(value) => setRole(value as StoreStaffRole)}>
                <SelectTrigger data-testid="staff-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STORE_STAFF_ROLES.map((item) => (
                    <SelectItem key={item} value={item}>{t(`roles.${item}`)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-end">
              <Button type="button" onClick={saveRole} disabled={busy || !userId} data-testid="staff-save-role">
                {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {t("saveRole")}
              </Button>
            </div>
            <div className="space-y-2">
              <Label htmlFor="staff-ceiling">{t("maxDiscountAmount")}</Label>
              <Input
                id="staff-ceiling"
                inputMode="numeric"
                value={ceiling}
                onChange={(event) => setCeiling(event.target.value)}
                data-testid="staff-ceiling"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="staff-bps">{t("maxDiscountBps")}</Label>
              <Input
                id="staff-bps"
                inputMode="numeric"
                value={bps}
                onChange={(event) => setBps(event.target.value)}
                data-testid="staff-bps"
              />
            </div>
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <Label htmlFor="staff-cancel">{t("canCancel")}</Label>
              <Switch id="staff-cancel" checked={canCancel} onCheckedChange={setCanCancel} />
            </div>
            <div className="flex items-center justify-between rounded-md border px-3 py-2">
              <Label htmlFor="staff-refund">{t("canRefund")}</Label>
              <Switch id="staff-refund" checked={canRefund} onCheckedChange={setCanRefund} />
            </div>
            <div className="sm:col-span-2">
              <Button type="button" variant="secondary" onClick={saveCeiling} disabled={busy} data-testid="staff-save-ceiling">
                {t("saveCeiling")}
              </Button>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="staff-pin">{t("pin")}</Label>
              <Input
                id="staff-pin"
                type="password"
                autoComplete="new-password"
                inputMode="numeric"
                value={pin}
                onChange={(event) => setPin(event.target.value)}
                data-testid="staff-pin"
              />
              <p className="text-xs text-muted-foreground">{t("pinHint")}</p>
              <Button type="button" onClick={savePin} disabled={busy || !userId} data-testid="staff-save-pin">
                {t("savePin")}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("staff")}</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? <p className="text-sm text-muted-foreground">{t("loading")}</p> : staff.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("emptyStaff")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("user")}</TableHead>
                  <TableHead>{t("role")}</TableHead>
                  <TableHead>{t("maxDiscountAmount")}</TableHead>
                  <TableHead>{t("pin")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {staff.map((row) => (
                  <TableRow key={row.user_id}>
                    <TableCell>{users.find((user) => user.user_id === row.user_id)?.owner_name ?? row.user_id}</TableCell>
                    <TableCell>{t(`roles.${row.role}`)}</TableCell>
                    <TableCell>{row.max_discount_amount}</TableCell>
                    <TableCell>
                      <Badge variant={row.has_pin ? "default" : "secondary"}>
                        {row.has_pin ? t("hasPin") : t("noPin")}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("audit")}</CardTitle>
        </CardHeader>
        <CardContent>
          {audit.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("emptyAudit")}</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("audit")}</TableHead>
                  <TableHead>{t("amount")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {audit.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell>{t(`actions.${entry.action}`, { defaultValue: entry.action })}</TableCell>
                    <TableCell>{entry.amount ?? "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
