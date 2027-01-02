package com.ferroboard.ferro_board_mobile

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit

/**
 * Lightweight background delta-sync worker scheduled strictly on unmetered Wi-Fi while charging.
 * Native Rust/Flutter foreground engine performs real-time WebSocket sync when app is open.
 */
class FerroSyncWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {
    override suspend fun doWork(): Result {
        // Record last background sync check timestamp; foreground resume flushes pending HLC Op-Log.
        applicationContext
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putLong(KEY_LAST_BG_CHECK_MS, System.currentTimeMillis())
            .apply()
        return Result.success()
    }

    companion object {
        private const val UNIQUE_WORK_NAME = "ferro_lan_bg_sync"
        const val PREFS_NAME = "ferro_bg_sync_prefs"
        const val KEY_LAST_BG_CHECK_MS = "last_bg_check_ms"

        fun schedule(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.UNMETERED)
                .setRequiresCharging(true)
                .build()
            val req = PeriodicWorkRequestBuilder<FerroSyncWorker>(30, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                UNIQUE_WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                req,
            )
        }
    }
}
