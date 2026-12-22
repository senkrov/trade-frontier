package com.senkrov.tradefrontier;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONObject;

@CapacitorPlugin(
        name = "FrontierNotifications",
        permissions = {
                @Permission(
                        alias = FrontierNotificationsPlugin.PERM_ALIAS_NOTIFICATIONS,
                        strings = { Manifest.permission.POST_NOTIFICATIONS }
                )
        }
)
public class FrontierNotificationsPlugin extends Plugin {
    static final String PERM_ALIAS_NOTIFICATIONS = "notifications";
    static final String CHANNEL_ID = "tf_homestead_reminders";
    static final String CHANNEL_NAME = "Homestead Reminders";
    static final String CHANNEL_DESCRIPTION =
            "Optional alerts when building upgrades finish or farm crops are ready.";

    static final int SLOT_UPGRADE = 1001;
    static final int SLOT_HARVEST = 1002;

    static final String EXTRA_REMINDER_ID = "tf_reminder_id";
    static final String EXTRA_REMINDER_TITLE = "tf_reminder_title";
    static final String EXTRA_REMINDER_BODY = "tf_reminder_body";

    private static final String ACTION_REMINDER_PREFIX =
            "com.senkrov.tradefrontier.ACTION_REMINDER_";
    private static final long MIN_LEAD_MS = 10_000L;
    private static final int MAX_TITLE_LEN = 80;
    private static final int MAX_BODY_LEN = 180;

    @Override
    public void load() {
        ensureNotificationChannel(getContext());
    }

    static void ensureNotificationChannel(Context context) {
        if (context == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                CHANNEL_NAME,
                NotificationManager.IMPORTANCE_DEFAULT
        );
        channel.setDescription(CHANNEL_DESCRIPTION);
        manager.createNotificationChannel(channel);
    }

    static boolean hasNotificationPermission(Context context) {
        if (context == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                    == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    static boolean canPostNotifications(Context context) {
        return context != null
                && hasNotificationPermission(context)
                && NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    private String resolvePermissionLabel(Context context, boolean systemEnabled) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return systemEnabled ? "granted" : "denied";
        }
        PermissionState state = getPermissionState(PERM_ALIAS_NOTIFICATIONS);
        return state != null ? state.toString() : "prompt";
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        Context context = getContext();
        boolean systemEnabled =
                context != null && NotificationManagerCompat.from(context).areNotificationsEnabled();
        boolean granted = hasNotificationPermission(context) && systemEnabled;
        JSObject result = new JSObject();
        result.put("supported", true);
        result.put("granted", granted);
        result.put("permission", resolvePermissionLabel(context, systemEnabled));
        result.put("systemEnabled", systemEnabled);
        call.resolve(result);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject result = new JSObject();
            result.put("granted", false);
            call.resolve(result);
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
                || hasNotificationPermission(context)) {
            JSObject result = new JSObject();
            result.put("granted", NotificationManagerCompat.from(context).areNotificationsEnabled());
            call.resolve(result);
            return;
        }
        requestPermissionForAlias(PERM_ALIAS_NOTIFICATIONS, call, "onPermissionResult");
    }

    @PermissionCallback
    private void onPermissionResult(PluginCall call) {
        Context context = getContext();
        JSObject result = new JSObject();
        result.put("granted", canPostNotifications(context));
        call.resolve(result);
    }

    @PluginMethod
    public void scheduleReminders(PluginCall call) {
        Context context = getContext();
        if (context == null) {
            JSObject result = new JSObject();
            result.put("scheduled", 0);
            call.resolve(result);
            return;
        }

        if (!canPostNotifications(context)) {
            cancelScheduledAlarms(context);
            JSObject result = new JSObject();
            result.put("scheduled", 0);
            call.resolve(result);
            return;
        }

        cancelScheduledAlarms(context);
        ensureNotificationChannel(context);

        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        JSArray reminders = call.getArray("reminders");
        if (alarmManager == null || reminders == null) {
            JSObject result = new JSObject();
            result.put("scheduled", 0);
            call.resolve(result);
            return;
        }

        long minTriggerAt = System.currentTimeMillis() + MIN_LEAD_MS;
        boolean scheduledUpgrade = false;
        boolean scheduledHarvest = false;

        for (int i = 0; i < reminders.length(); i++) {
            JSONObject item = reminders.optJSONObject(i);
            if (item == null) continue;
            int slotId = item.optInt("id", -1);
            if (slotId != SLOT_UPGRADE && slotId != SLOT_HARVEST) continue;

            long triggerAtMs = item.optLong("triggerAtMs", 0L);
            if (triggerAtMs <= minTriggerAt) continue;

            String title = sanitizeText(item.optString("title", ""), MAX_TITLE_LEN);
            String body = sanitizeText(item.optString("body", ""), MAX_BODY_LEN);
            if (title.isEmpty() || body.isEmpty()) continue;

            PendingIntent pendingIntent = buildAlarmPendingIntent(
                    context,
                    slotId,
                    title,
                    body,
                    PendingIntent.FLAG_UPDATE_CURRENT
            );
            if (pendingIntent == null) continue;

            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pendingIntent);
            if (slotId == SLOT_UPGRADE) {
                scheduledUpgrade = true;
            } else {
                scheduledHarvest = true;
            }
        }

        int scheduledCount = (scheduledUpgrade ? 1 : 0) + (scheduledHarvest ? 1 : 0);
        JSObject result = new JSObject();
        result.put("scheduled", scheduledCount);
        call.resolve(result);
    }

    @PluginMethod
    public void cancelAll(PluginCall call) {
        Context context = getContext();
        if (context != null) {
            cancelScheduledAlarms(context);
            NotificationManagerCompat.from(context).cancelAll();
        }
        call.resolve();
    }

    private static void cancelScheduledAlarms(Context context) {
        AlarmManager alarmManager = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        int[] slots = new int[] { SLOT_UPGRADE, SLOT_HARVEST };
        for (int slotId : slots) {
            PendingIntent existing = buildAlarmPendingIntent(
                    context,
                    slotId,
                    null,
                    null,
                    PendingIntent.FLAG_NO_CREATE
            );
            if (existing != null) {
                if (alarmManager != null) {
                    alarmManager.cancel(existing);
                }
                existing.cancel();
            }
        }
    }

    private static PendingIntent buildAlarmPendingIntent(
            Context context,
            int slotId,
            String title,
            String body,
            int baseFlag
    ) {
        Intent intent = new Intent(context, NotificationAlarmReceiver.class);
        intent.setAction(ACTION_REMINDER_PREFIX + slotId);
        intent.putExtra(EXTRA_REMINDER_ID, slotId);
        if (title != null) {
            intent.putExtra(EXTRA_REMINDER_TITLE, title);
        }
        if (body != null) {
            intent.putExtra(EXTRA_REMINDER_BODY, body);
        }
        return PendingIntent.getBroadcast(
                context,
                slotId,
                intent,
                baseFlag | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static String sanitizeText(String raw, int maxLen) {
        if (raw == null) return "";
        String cleaned = raw.replace('\r', ' ').replace('\n', ' ').trim();
        if (cleaned.length() > maxLen) {
            cleaned = cleaned.substring(0, maxLen).trim();
        }
        return cleaned;
    }
}
