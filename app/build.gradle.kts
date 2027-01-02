plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.android)
}

android {
    namespace = "com.steelsalloys.leeg"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.steelsalloys.leeg"
        minSdk = 29
        targetSdk = 36
        versionCode = 1
        versionName = "2.0.0-p1"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    flavorDimensions += "network"
    productFlavors {
        create("offline") {
            dimension = "network"
            buildConfigField("String", "NET_PROFILE", "\"OFFLINE\"")
            buildConfigField("String", "ODM_BASE_URL", "\"http://127.0.0.1:8420\"")
            buildConfigField("Boolean", "ALLOW_ONLINE_EGRESS", "false")
        }
        create("lan") {
            dimension = "network"
            applicationIdSuffix = ".lan"
            buildConfigField("String", "NET_PROFILE", "\"LAN\"")
            buildConfigField("String", "ODM_BASE_URL", "\"http://127.0.0.1:8420\"")
            buildConfigField("Boolean", "ALLOW_ONLINE_EGRESS", "false")
        }
        create("online") {
            dimension = "network"
            applicationIdSuffix = ".online"
            buildConfigField("String", "NET_PROFILE", "\"ONLINE\"")
            buildConfigField("String", "ODM_BASE_URL", "\"http://127.0.0.1:8420\"")
            buildConfigField("Boolean", "ALLOW_ONLINE_EGRESS", "true")
        }
    }

    val keystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
    val keystorePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
    val keyAlias = System.getenv("ANDROID_KEY_ALIAS")
    val keyPassword = System.getenv("ANDROID_KEY_PASSWORD")
    val anySigningVarSet = !keystorePath.isNullOrBlank() ||
        !keystorePassword.isNullOrBlank() ||
        !keyAlias.isNullOrBlank() ||
        !keyPassword.isNullOrBlank()
    val hasReleaseSigning = !keystorePath.isNullOrBlank() &&
        !keystorePassword.isNullOrBlank() &&
        !keyAlias.isNullOrBlank() &&
        !keyPassword.isNullOrBlank() &&
        file(keystorePath).exists()

    if (anySigningVarSet && !hasReleaseSigning) {
        throw org.gradle.api.GradleException(
            "Incomplete or missing release signing configuration: ensure ANDROID_KEYSTORE_PATH exists " +
                "and ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD are all set."
        )
    }

    signingConfigs {
        if (hasReleaseSigning) {
            create("release") {
                storeFile = file(keystorePath!!)
                storePassword = keystorePassword
                this.keyAlias = keyAlias
                this.keyPassword = keyPassword
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (hasReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }
}

// Native Android GUI uses app/src/main/res/ resources directly (no WebUI bundle required).
// Optional manual web-asset sync tasks remain available if explicitly invoked.
val buildWebAssets = tasks.register<Exec>("buildWebAssets") {
    description = "Optional: builds the Vite web bundle with relative asset paths."
    workingDir = rootProject.projectDir
    environment("VITE_BASE_PATH", "./")
    val isWindows = org.gradle.internal.os.OperatingSystem.current().isWindows
    commandLine(if (isWindows) listOf("cmd", "/c", "npm", "run", "build") else listOf("npm", "run", "build"))
}

val syncWebAssets = tasks.register<Sync>("syncWebAssets") {
    description = "Optional: copies Vite dist/ output into src/main/assets/dist."
    dependsOn(buildWebAssets)
    from(rootProject.layout.projectDirectory.dir("dist"))
    into(layout.projectDirectory.dir("src/main/assets/dist"))
}

dependencies {
    implementation(libs.kotlinx.coroutines.android)
    testImplementation(libs.junit)
}
