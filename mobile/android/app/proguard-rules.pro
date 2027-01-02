# Preserve Room-generated WorkDatabase_Impl and WorkManager constructors under R8 full mode
-keep class * extends androidx.room.RoomDatabase {
    <init>();
}
-keep class androidx.work.impl.WorkDatabase_Impl {
    <init>();
}
-keep class androidx.work.** { *; }
-keep class com.ferroboard.ferro_board_mobile.FerroSyncWorker {
    public <init>(android.content.Context, androidx.work.WorkerParameters);
}

# Preserve flutter_local_notifications classes invoked via reflection/serialization
-keep class com.dexterous.** { *; }
