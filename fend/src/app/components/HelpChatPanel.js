"use client";

import { useEffect, useRef } from "react";
import { Box, Button, IconButton, Paper, Stack, TextField, Tooltip, Typography } from "@mui/material";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import RestartAltRoundedIcon from "@mui/icons-material/RestartAltRounded";
import SendRoundedIcon from "@mui/icons-material/SendRounded";

export default function HelpChatPanel({
  panelSx,
  config,
  humanSupportEnabled,
  startNewAIChat,
  onClose,
  unreadCount,
  dismissNewMessageNotice,
  messages,
  sending,
  started,
  visitorChecked,
  signedIn,
  visitor,
  updateVisitor,
  visitorError,
  sendMessage,
  input,
  setInput,
}) {
  const messagesContainerRef = useRef(null);

  useEffect(() => {
    if (!started || !messagesContainerRef.current) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const container = messagesContainerRef.current;
      if (container) container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [messages, sending, started]);

  return (
    <Paper elevation={12} sx={{ ...panelSx, overflow: "hidden", borderRadius: 3, border: "1px solid var(--color-border)" }}>
      <Box sx={{ bgcolor: "var(--color-primary)", color: "#ffffff", px: 2, py: 1.5, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <Box><Typography sx={{ fontWeight: 850, fontSize: 15 }}>{config.title}</Typography><Typography sx={{ color: "#dbe8ff", fontSize: 11 }}>{config.subtitle}</Typography></Box>
        <Stack direction="row" spacing={0.25}>
          {humanSupportEnabled && (
            <Tooltip title="Start a new AI chat">
              <IconButton size="small" aria-label="Start a new AI chat" onClick={startNewAIChat} sx={{ color: "white" }}><RestartAltRoundedIcon fontSize="small" /></IconButton>
            </Tooltip>
          )}
          <IconButton size="small" aria-label="Close chat" onClick={onClose} sx={{ color: "white" }}><CloseRoundedIcon fontSize="small" /></IconButton>
        </Stack>
      </Box>
      {unreadCount > 0 && (
        <Box role="status" sx={{ px: 1.5, py: 1, bgcolor: "#b42318", color: "#ffffff", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 1 }}>
          <Typography sx={{ fontSize: 12, fontWeight: 800 }}>
            {unreadCount === 1 ? "New message arrived" : `${unreadCount} new messages arrived`}
          </Typography>
          <Button type="button" size="small" onClick={dismissNewMessageNotice} sx={{ minWidth: 0, color: "#ffffff", borderColor: "rgba(255,255,255,0.7)", textTransform: "none", fontSize: 11 }} variant="outlined">
            Mark read
          </Button>
        </Box>
      )}
      <Stack ref={messagesContainerRef} spacing={1} sx={{ p: 1.5, height: 280, overflowY: "auto", bgcolor: "var(--color-background)" }} aria-live="polite">
        {messages.map((message, index) => (
          <Box key={message.messageId ? `message-${message.messageId}` : `${message.role}-${index}`} sx={{ alignSelf: message.role === "user" ? "flex-end" : "flex-start", maxWidth: "88%", px: 1.25, py: 1, borderRadius: message.role === "user" ? "14px 14px 3px 14px" : "14px 14px 14px 3px", bgcolor: message.role === "user" ? "var(--color-primary-soft)" : "#ffffff", color: "var(--color-text-primary)", border: "1px solid var(--color-border)" }}>
            <Typography sx={{ fontSize: 13, lineHeight: 1.5 }}>{message.text}</Typography>
          </Box>
        ))}
        {sending && <Typography sx={{ color: "var(--color-text-secondary)", fontSize: 12 }}>{config.thinking}</Typography>}
      </Stack>
      {visitorChecked && !signedIn && (
        <Box sx={{ px: 1.5, py: 1.25, bgcolor: "#ffffff", borderTop: "1px solid var(--color-border)" }}>
          <Typography sx={{ fontSize: 12, fontWeight: 800, mb: 0.75 }}>Before we begin, please share your name and email.</Typography>
          <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
            <TextField size="small" required fullWidth label="Your name" value={visitor.name} onChange={(event) => updateVisitor("name", event.target.value)} autoComplete="name" />
            <TextField size="small" required fullWidth type="email" label="Email address" value={visitor.email} onChange={(event) => updateVisitor("email", event.target.value)} autoComplete="email" />
          </Stack>
          {visitorError && <Typography role="alert" sx={{ mt: 0.75, color: "#b42318", fontSize: 12 }}>{visitorError}</Typography>}
        </Box>
      )}
      <Box component="form" onSubmit={sendMessage} sx={{ display: "flex", gap: 1, p: 1.25, bgcolor: "#ffffff", borderTop: "1px solid var(--color-border)" }}>
        <TextField size="small" fullWidth value={input} onChange={(event) => setInput(event.target.value)} placeholder={config.placeholder} aria-label={config.placeholder} />
        <IconButton type="submit" aria-label="Send message" disabled={!input.trim() || sending} sx={{ bgcolor: "var(--color-accent)", color: "var(--color-text-primary)", borderRadius: 2, "&:hover": { bgcolor: "var(--color-accent-dark)" } }}><SendRoundedIcon fontSize="small" /></IconButton>
      </Box>
    </Paper>
  );
}
