package com.senkrov.tradefrontier;

import android.Manifest;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

public class NotificationAlarmReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                        != PackageManager.PERMISSION_GRANTED) {
            return;
        }

        NotificationManagerCompat notificationManager = NotificationManagerCompat.from(context);
        if (!notificationManager.areNotificationsEnabled()) {
            return;
        }

        int reminderId = intent.getIntExtra(FrontierNotificationsPlugin.EXTRA_REMINDER_ID, -1);
        if (reminderId != FrontierNotificationsPlugin.SLOT_UPGRADE
                && reminderId != FrontierNotificationsPlugin.SLOT_HARVEST) {
            return;
        }

        String title = intent.getStringExtra(FrontierNotificationsPlugin.EXTRA_REMINDER_TITLE);
        String body = intent.getStringExtra(FrontierNotificationsPlugin.EXTRA_REMINDER_BODY);
        if (title == null || title.trim().isEmpty() || body == null || body.trim().isEmpty()) {
            return;
        }

        FrontierNotificationsPlugin.ensureNotificationChannel(context);

        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
                context,
                reminderId,
                launchIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String trimmedTitle = title.trim();
        String trimmedBody = body.trim();
        NotificationCompat.Builder builder = new NotificationCompat.Builder(
                context,
                FrontierNotificationsPlugin.CHANNEL_ID
        )
                .setSmallIcon(R.drawable.ic_stat_trade_frontier)
                .setContentTitle(trimmedTitle)
                .setContentText(trimmedBody)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(trimmedBody))
                .setPriority(NotificationCompat.PRIORITY_DEFAULT)
                .setCategory(NotificationCompat.CATEGORY_REMINDER)
                .setAutoCancel(true)
                .setContentIntent(contentIntent);

        try {
            notificationManager.notify(reminderId, builder.build());
        } catch (SecurityException ignored) {
            // Permission may have been revoked between check and post.
        }
    }
}
