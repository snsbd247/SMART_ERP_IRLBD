/**
 * Approval PIN and signature settings for the signed-in user.
 *
 * Once a PIN is set, every approval decision asks for it. The signature image is
 * stored on the backend's private disk and is recorded with each decision.
 */
import { useEffect, useRef, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { ShieldCheck, PenLine, Upload, Trash2 } from "lucide-react";
import {
  approvalSettings,
  clearApprovalPin,
  fetchSignatureUrl,
  setApprovalPin,
  uploadSignature,
} from "@/lib/approvals-api";

export default function ApprovalSecurityCard() {
  const { toast } = useToast();
  const [hasPin, setHasPin] = useState(false);
  const [hasSignature, setHasSignature] = useState(false);
  const [pin, setPin] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [signatureUrl, setSignatureUrl] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const refresh = async () => {
    try {
      const s = await approvalSettings();
      setHasPin(s.has_pin);
      setHasSignature(s.has_signature);
      if (s.has_signature) {
        const url = await fetchSignatureUrl();
        setSignatureUrl((old) => {
          if (old) URL.revokeObjectURL(old);
          return url;
        });
      }
    } catch {
      /* the card simply stays empty if approvals are not reachable */
    }
  };

  useEffect(() => {
    void refresh();
    return () => {
      setSignatureUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return null;
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const savePin = async () => {
    if (pin.trim().length < 4) {
      toast({ title: "PIN too short", description: "Use at least 4 digits.", variant: "destructive" });
      return;
    }
    setBusy(true);
    try {
      await setApprovalPin(pin.trim(), password);
      toast({ title: "Approval PIN saved" });
      setPin("");
      setPassword("");
      await refresh();
    } catch (e: any) {
      toast({ title: "Could not save PIN", description: e?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const removePin = async () => {
    setBusy(true);
    try {
      await clearApprovalPin(password);
      toast({ title: "Approval PIN removed" });
      setPassword("");
      await refresh();
    } catch (e: any) {
      toast({ title: "Could not remove PIN", description: e?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const onPickSignature = async (file?: File | null) => {
    if (!file) return;
    setBusy(true);
    try {
      await uploadSignature(file);
      toast({ title: "Signature saved" });
      await refresh();
    } catch (e: any) {
      toast({ title: "Could not save signature", description: e?.message, variant: "destructive" });
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <ShieldCheck className="w-4 h-4" /> Approval Security
          {hasPin && <Badge variant="secondary">PIN set</Badge>}
          {hasSignature && <Badge variant="secondary">Signature on file</Badge>}
        </CardTitle>
        <CardDescription>
          Set a PIN and upload your signature so your approvals carry proof of who signed them
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-2">
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium">
                {hasPin ? "New approval PIN" : "Approval PIN"}
              </label>
              <Input
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="4 to 12 digits"
              />
            </div>
            <div>
              <label className="mb-1 block text-sm font-medium">Your account password</label>
              <Input
                type="password"
                autoComplete="off"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Confirm it is you"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void savePin()} disabled={busy || !password || !pin}>
              <ShieldCheck className="mr-1 h-4 w-4" /> {hasPin ? "Change PIN" : "Set PIN"}
            </Button>
            {hasPin && (
              <Button size="sm" variant="outline" onClick={() => void removePin()} disabled={busy || !password}>
                <Trash2 className="mr-1 h-4 w-4" /> Remove PIN
              </Button>
            )}
          </div>
        </div>

        <div className="space-y-2 border-t pt-4">
          <div className="flex items-center gap-2 text-sm font-medium">
            <PenLine className="h-4 w-4" /> Signature image
          </div>
          {signatureUrl && (
            <img
              src={signatureUrl}
              alt="Your signature"
              className="h-20 rounded border bg-white object-contain p-1"
            />
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => void onPickSignature(e.target.files?.[0])}
          />
          <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()} disabled={busy}>
            <Upload className="mr-1 h-4 w-4" /> {hasSignature ? "Replace signature" : "Upload signature"}
          </Button>
          <p className="text-xs text-muted-foreground">PNG, JPG or WebP, up to 2 MB.</p>
        </div>
      </CardContent>
    </Card>
  );
}
