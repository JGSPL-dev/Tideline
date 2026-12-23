# Shrinking settings for the watch app's release build (R8, see build.gradle.kts).
# The libraries bring their own rules (Media3, WorkManager, Compose, Play services); the app's own services, worker and
# activity are kept because the manifest names them.

# Keep class and method names: the app's crash notes (CrashLog) go to the phone's Source health report and should be
# readable without a mapping file. Unused code is still removed, which is where nearly all the size goes.
-dontobfuscate
-keepattributes SourceFile,LineNumberTable
