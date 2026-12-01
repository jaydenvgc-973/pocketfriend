import React from "react";
import { Input } from "@/components/ui/input";
import PositionInput from "@/components/location/PositionInput";
import WorkerWorkZoneSelect from "@/components/location/WorkerWorkZoneSelect";
import { workZoneKey, readZoneAssignment, writeZoneAssignment } from "@/lib/zoneAssignments";

/**
 * StandaloneWorkerEmploymentFields — one employee's existing employment fields at a
 * workplace that is the whole location (not a business inside a larger property).
 *
 * Pay type, rate, position, shift start/end and work days are unchanged. The working-zone
 * selector is the same saved assignment the workplace editors use, keyed to THIS employer
 * so a second job keeps its own working zone.
 */
export default function StandaloneWorkerEmploymentFields({ form, update, workerId, zones = [], housingContext = {} }) {
  const key = workZoneKey(workerId, null);
  return (
    <>
      <WorkerWorkZoneSelect
        zones={zones}
        value={readZoneAssignment(housingContext, key)}
        onChange={(zoneName) => update("resident_housing_context", writeZoneAssignment(housingContext, key, zoneName))}
      />
      <div className="grid grid-cols-3 gap-2">
        <div className="flex flex-col gap-1">
          <label className="text-xs text-muted-foreground uppercase tracking-wider">Type</label>
          <select value={form.worker_pay_type[workerId] || 'hourly'} onChange={(e) => update("worker_pay_type", { ...form.worker_pay_type, [workerId]: e.target.value })} className="text-xs px-2 py-1.5 bg-input border border-border rounded text-foreground">
            <option value="hourly">Hourly</option>
            <option value="annual">Annual</option>
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs text-muted-foreground uppercase tracking-wider">Rate</label>
          <div className="flex items-center gap-1">
            <span className="text-xs">$</span>
            <Input type="number" value={form.worker_pay_rates[workerId] || 0} onChange={(e) => update("worker_pay_rates", { ...form.worker_pay_rates, [workerId]: parseFloat(e.target.value) || 0 })} className="h-8 text-xs flex-1" placeholder="15" />
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs text-muted-foreground uppercase tracking-wider">Position</label>
          <PositionInput category={form.category} value={form.worker_job_titles[workerId] || ''} onChange={(val) => update("worker_job_titles", { ...form.worker_job_titles, [workerId]: val })} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-border">
        <div className="flex flex-col gap-1">
          <label className="text-xs text-muted-foreground uppercase tracking-wider">Shift Start</label>
          <Input type="time" value={form.worker_shifts?.[workerId]?.start || '09:00'} onChange={(e) => update("worker_shifts", { ...form.worker_shifts, [workerId]: { ...form.worker_shifts?.[workerId], start: e.target.value } })} className="h-8 text-xs" />
        </div>
        <div className="flex flex-col gap-1">
          <label className="text-xs text-muted-foreground uppercase tracking-wider">Shift End</label>
          <Input type="time" value={form.worker_shifts?.[workerId]?.end || '17:00'} onChange={(e) => update("worker_shifts", { ...form.worker_shifts, [workerId]: { ...form.worker_shifts?.[workerId], end: e.target.value } })} className="h-8 text-xs" />
        </div>
      </div>
      <div className="pt-1 border-t border-border">
        <label className="text-xs text-muted-foreground uppercase tracking-wider mb-1 block">Work Days</label>
        <div className="flex gap-1 flex-wrap">
          {['Su','Mo','Tu','We','Th','Fr','Sa'].map((d, i) => {
            const shiftDays = form.worker_shifts?.[workerId]?.days || [1,2,3,4,5];
            const active = shiftDays.includes(i);
            return (
              <button key={i} type="button" onClick={() => {
                const cur = form.worker_shifts?.[workerId]?.days || [1,2,3,4,5];
                const newDays = active ? cur.filter(x => x !== i) : [...cur, i].sort();
                update("worker_shifts", { ...form.worker_shifts, [workerId]: { ...form.worker_shifts?.[workerId], days: newDays } });
              }}
                className={`w-7 h-7 rounded-full text-[10px] font-medium border transition-colors ${active ? 'bg-primary text-primary-foreground border-primary' : 'bg-card border-border text-muted-foreground hover:border-primary/40'}`}>{d}</button>
            );
          })}
        </div>
      </div>
    </>
  );
}