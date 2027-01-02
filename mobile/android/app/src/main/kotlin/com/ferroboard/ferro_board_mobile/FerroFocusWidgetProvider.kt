package com.ferroboard.ferro_board_mobile

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews
import org.json.JSONArray

class FerroFocusWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        for (appWidgetId in appWidgetIds) {
            updateAppWidget(context, appWidgetManager, appWidgetId)
        }
    }

    companion object {
        const val PREFS_NAME = "ferro_widget_prefs"
        const val KEY_TOP3 = "top3_json"

        fun updateAppWidget(context: Context, manager: AppWidgetManager, widgetId: Int) {
            val views = RemoteViews(context.packageName, R.layout.ferro_focus_widget)
            val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getString(KEY_TOP3, "[]") ?: "[]"
            val items = try {
                JSONArray(raw)
            } catch (_: Throwable) {
                JSONArray()
            }

            val ids = intArrayOf(R.id.item_1, R.id.item_2, R.id.item_3)
            for (i in 0 until 3) {
                if (i < items.length()) {
                    val obj = items.getJSONObject(i)
                    val code = obj.optString("code")
                    val title = obj.optString("title")
                    views.setTextViewText(ids[i], if (code.isNotEmpty()) "$code  $title" else title)
                } else {
                    views.setTextViewText(ids[i], if (i == 0) "Mở Ferro Board để thêm việc" else "")
                }
            }

            val quickIntent = Intent(Intent.ACTION_VIEW, Uri.parse("ferroboard://quick-capture")).apply {
                setPackage(context.packageName)
            }
            val pending = PendingIntent.getActivity(
                context,
                0,
                quickIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            views.setOnClickPendingIntent(R.id.btn_quick_add, pending)
            manager.updateAppWidget(widgetId, views)
        }
    }
}
