import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

/**
 * FollowDepartureModal — a followed character has gone somewhere on their own.
 *
 * Their departure has already happened and is not waiting on this answer. When the destination
 * is one this account can actually reach, the user may continue following them there through the
 * existing Scenes transition; when it is not, they are told plainly, in plain words about the
 * place — never about accounts, permissions or the app's own machinery.
 */
export default function FollowDepartureModal({ departure, onContinue, onStay }) {
  const open = !!departure;
  const name = departure?.name || "They";

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onStay?.(); }}>
      <DialogContent className="max-w-sm rounded-2xl">
        <DialogHeader>
          <DialogTitle className="text-base">{name} {departure?.label}.</DialogTitle>
          <DialogDescription className="text-sm leading-relaxed">
            {departure?.accessible
              ? `Would you like to continue following ${name}?`
              : `This location is out of bounds. You cannot continue following ${name} there.`}
          </DialogDescription>
        </DialogHeader>
        {departure?.accessible ? (
          <div className="flex gap-2">
            <Button className="flex-1 rounded-xl" onClick={onContinue}>Continue Following</Button>
            <Button variant="secondary" className="flex-1 rounded-xl" onClick={onStay}>Stay Here</Button>
          </div>
        ) : (
          <Button className="w-full rounded-xl" onClick={onStay}>Okay</Button>
        )}
      </DialogContent>
    </Dialog>
  );
}