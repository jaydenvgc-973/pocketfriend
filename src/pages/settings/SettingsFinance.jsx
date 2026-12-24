import React, { useState } from "react";
import { base44 } from "@/api/base44Client";
import { DollarSign } from "lucide-react";
import SettingsHeader from "@/components/settings/ui/SettingsHeader";
import SettingsScreen from "@/components/settings/ui/SettingsScreen";
import SettingsGroup from "@/components/settings/ui/SettingsGroup";
import SettingsSectionLabel from "@/components/settings/ui/SettingsSectionLabel";
import SettingsNavRow from "@/components/settings/ui/SettingsNavRow";

/**
 * Finance & Accounts — the way into the finance page, plus the two manual triggers that
 * already existed in Settings. Both keep their original backend calls and reporting.
 */
export default function SettingsFinance() {
  const [isProcessingPayday, setIsProcessingPayday] = useState(false);
  const [paydayResult, setPaydayResult] = useState(null);
  const [isProcessingBills, setIsProcessingBills] = useState(false);
  const [billsResult, setBillsResult] = useState(null);

  const handleForcePayday = () => {
    setIsProcessingPayday(true);
    setPaydayResult(null);
    // processPayroll can take 30-60s — do not await, poll for completion
    base44.functions.invoke('processPayroll', {})
      .then(res => {
        const paid = res.data?.paid ?? res.data?.processed ?? (res.data?.payroll?.length || 0);
        setPaydayResult({ success: true, count: paid });
      })
      .catch(() => setPaydayResult({ success: false }))
      .finally(() => setIsProcessingPayday(false));
  };

  const handleForceBills = () => {
    setIsProcessingBills(true);
    setBillsResult(null);
    // Run housing costs + all recurring expenses (phone, gym, etc.) in parallel
    Promise.all([
      base44.functions.invoke('processHousingCosts', {}),
      base44.functions.invoke('processRecurringExpenses', { catchUp: true }),
    ])
      .then(([housingRes, recurringRes]) => {
        const count = (housingRes.data?.processed || 0) + (recurringRes.data?.processedCount || 0);
        setBillsResult({ success: true, count });
      })
      .catch(() => setBillsResult({ success: false }))
      .finally(() => setIsProcessingBills(false));
  };

  return (
    <>
      <SettingsHeader title="Finance & Accounts" subtitle="Balances, payroll and billing" />
      <SettingsScreen>
        <SettingsSectionLabel>Accounts</SettingsSectionLabel>
        <SettingsGroup>
          <SettingsNavRow
            to="/finance"
            icon={DollarSign}
            title="View Finance & Accounts"
            subtitle="Balances, income, expenses, and manual account controls"
          />
        </SettingsGroup>

        <SettingsSectionLabel className="pt-1">Manual Triggers</SettingsSectionLabel>
        <SettingsGroup>
          <SettingsNavRow
            icon={DollarSign}
            title="Force a Payday"
            subtitle={
              isProcessingPayday ? "Processing payroll..."
                : paydayResult?.success ? `Done — ${paydayResult.count} character(s) paid`
                : paydayResult?.success === false ? "Payroll failed. Try again."
                : "Manually trigger payroll for all working characters"
            }
            onClick={isProcessingPayday ? undefined : handleForcePayday}
            disabled={isProcessingPayday}
          />
          <SettingsNavRow
            icon={DollarSign}
            title="Force Pay Bills"
            subtitle={
              isProcessingBills ? "Processing bills..."
                : billsResult?.success ? `Done — ${billsResult.count} character(s) billed`
                : billsResult?.success === false ? "Billing failed. Try again."
                : "Deduct rent & utilities from all characters now"
            }
            onClick={isProcessingBills ? undefined : handleForceBills}
            disabled={isProcessingBills}
          />
        </SettingsGroup>
      </SettingsScreen>
    </>
  );
}