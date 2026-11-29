import React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import SchoolEnrollmentSection from "@/components/location/SchoolEnrollmentSection";

/**
 * SchoolStudentsModal — what a non-owner may do at a school shared across accounts:
 * enroll their own characters and keep those students' course and class days current.
 *
 * The school's own setup (name, zones, tuition, campus structure, other students) stays
 * with the account that owns it; the write goes through the enrollment function so the
 * student's account never needs to own the school.
 */
export default function SchoolStudentsModal({ location, onClose, onChanged }) {
  if (!location) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm sm:p-4">
      <div className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-card border border-border rounded-t-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-3 px-4 py-3 border-b border-border sticky top-0 bg-card z-10">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground truncate">{location.name}</p>
            <p className="text-[11px] text-muted-foreground">
              Enroll your own characters. The school's own setup stays with the account that owns it.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground transition-colors flex-shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4">
          <SchoolEnrollmentSection location={location} onUpdate={() => onChanged?.()} />
        </div>
      </div>
    </div>,
    document.body
  );
}