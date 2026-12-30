package dev.hermesgots

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

/**
 * Keeps a model download alive when the app goes to the background: an ongoing notification shows
 * the percentage and offers Cancel, and the download itself resumes on a dropped connection.
 */
class LocalModelDownloadService : Service() {
    private var worker: Thread? = null
    private val main = Handler(Looper.getMainLooper())

    override fun onCreate() {
        super.onCreate()
        channel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_CANCEL) {
            val id = intent.getStringExtra(EXTRA_ID) ?: noticeId
            if (id != null) LocalModelStore.cancelDownload(applicationContext, id)
            worker?.interrupt()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        val id = intent?.getStringExtra(EXTRA_ID)
        val model = LocalSttModels.model(id)
        if (id == null || model == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (busy) return START_NOT_STICKY
        busy = true
        noticeId = id
        val starting = notice(model.title, 0)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTICE_ID, starting, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTICE_ID, starting)
        }
        worker = Thread(
            {
                LocalModelStore.download(applicationContext, id) { percent ->
                    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                    manager.notify(NOTICE_ID, notice(model.title, percent))
                }
                main.post {
                    stopForeground(STOP_FOREGROUND_REMOVE)
                    stopSelf()
                }
            },
            "gots-model-download",
        ).also { it.start() }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        super.onDestroy()
        worker?.interrupt()
        busy = false
        noticeId = null
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun channel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val existing = NotificationChannel(CHANNEL, "Model download", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Shows a transcription model download's progress and lets you cancel it."
            setShowBadge(false)
        }
        manager.createNotificationChannel(existing)
    }

    private fun notice(title: String, percent: Int): Notification {
        val cancel = PendingIntent.getService(
            this,
            NOTICE_ID,
            Intent(this, LocalModelDownloadService::class.java)
                .setAction(ACTION_CANCEL)
                .putExtra(EXTRA_ID, noticeId),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_bubble_mic)
            .setContentTitle(title)
            .setContentText("Downloading model · $percent%")
            .setProgress(100, percent.coerceIn(0, 100), false)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_PROGRESS)
            .addAction(0, "Cancel", cancel)
            .build()
    }

    companion object {
        private const val CHANNEL = "local-model-download"
        private const val NOTICE_ID = 4212
        private const val ACTION_START = "dev.hermesgots.model.START"
        private const val ACTION_CANCEL = "dev.hermesgots.model.CANCEL"
        private const val EXTRA_ID = "model"

        @Volatile
        private var busy = false

        @Volatile
        private var noticeId: String? = null

        fun isBusy(): Boolean = busy

        fun start(context: Context, id: String) {
            val intent = Intent(context, LocalModelDownloadService::class.java)
                .setAction(ACTION_START)
                .putExtra(EXTRA_ID, id)
            ContextCompat.startForegroundService(context, intent)
        }
    }
}
