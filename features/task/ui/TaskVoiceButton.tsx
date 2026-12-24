'use client';

import { useMemo } from 'react';
import { isAuthenticatedUser } from '@/entities/user';
import type { ParsedTaskVoiceResult } from '@/entities/voice';
import { mapVoiceResultToTaskDraft } from '@/features/task/lib/map-voice-to-task-draft';
import { useAccess } from '@/features/access';
import { useStore } from '@/shared/store/store-config';
import { VoiceButton } from '@/features/voice/ui/VoiceButton';
import { VoiceRecorder } from '@/features/voice/ui/VoiceRecorder';
import { useVoiceInput } from '@/features/voice/hooks/use-voice-input';
import { useVoiceErrorMessage } from '@/features/voice/hooks/use-voice-error-message';
import { toast } from 'react-toastify';

interface TaskVoiceButtonProps {
  size?: 'default' | 'sm' | 'lg' | 'icon';
  className?: string;
}

export function TaskVoiceButton({ size = 'lg', className }: TaskVoiceButtonProps) {
  const { profile } = useAccess();
  const { openTaskFormFromVoice, goals } = useStore();
  const resolveErrorMessage = useVoiceErrorMessage();
  const isAuthenticated = isAuthenticatedUser(profile);

  const voiceGoals = useMemo(
    () => goals.map((goal) => ({ id: goal.id, title: goal.title })),
    [goals]
  );

  const voice = useVoiceInput<ParsedTaskVoiceResult>({
    entityType: 'task',
    goals: voiceGoals,
    onResult: (result) => {
      openTaskFormFromVoice(mapVoiceResultToTaskDraft(result.parsed));
    },
    onError: (error) => {
      toast.error(resolveErrorMessage(error));
    },
  });

  if (!isAuthenticated) {
    return null;
  }

  return (
    <>
      <VoiceButton onClick={voice.open} disabled={voice.isProcessing} size={size} className={className} />

      <VoiceRecorder
        open={voice.isOpen}
        onOpenChange={(open) => {
          if (!open) {
            voice.close();
          }
        }}
        status={voice.status}
        durationMs={voice.durationMs}
        onStart={voice.startRecording}
        onStop={voice.stopRecording}
        onCancel={voice.cancelRecording}
      />
    </>
  );
}
