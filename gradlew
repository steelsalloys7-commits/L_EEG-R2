#!/usr/bin/env sh
# Minimal Gradle wrapper launcher for L_EEG-R2 (:app).
# Uses gradle-wrapper.jar when present; falls back to system `gradle` (e.g. from setup-gradle in CI).
set -eu

APP_HOME="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
WRAPPER_JAR="$APP_HOME/gradle/wrapper/gradle-wrapper.jar"

if [ -f "$WRAPPER_JAR" ]; then
  if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/java" ]; then
    JAVACMD="$JAVA_HOME/bin/java"
  else
    JAVACMD="java"
  fi
  exec "$JAVACMD" -classpath "$WRAPPER_JAR" org.gradle.wrapper.GradleWrapperMain "$@"
elif command -v gradle >/dev/null 2>&1; then
  exec gradle -p "$APP_HOME" "$@"
else
  echo "ERROR: Neither gradle/wrapper/gradle-wrapper.jar nor system 'gradle' was found." >&2
  echo "Install Gradle 8.11.1 (or run via GitHub Actions setup-gradle) and generate the wrapper jar with: gradle wrapper" >&2
  exit 1
fi
