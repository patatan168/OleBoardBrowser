#include <dlfcn.h>
#include <jni.h>
#include <malloc.h>

// セッション解放後に一度だけ、プロセスの未使用ページを OS に返す。割り当て方針は変えない。
JNIEXPORT void JNICALL
Java_expo_modules_imagesafety_SafetyNative_releaseUnusedPages(JNIEnv *env, jobject instance) {
    // minSdk 24 には mallopt がないため、実行時に解決する。
    int (*purge)(int, int) = dlsym(RTLD_DEFAULT, "mallopt");
    if (purge != NULL) purge(M_PURGE_ALL, 0);
}

// Kotlin と同じ正規化表を使い、224×224 の ARGB から CHW への中間コピーを省く。
JNIEXPORT jboolean JNICALL
Java_expo_modules_imagesafety_SafetyNative_writeChannels(
        JNIEnv *env, jobject instance, jintArray pixels, jfloatArray table, jobject target) {
    enum { count = 224 * 224 };
    if ((*env)->GetArrayLength(env, pixels) != count ||
        (*env)->GetArrayLength(env, table) != 768 ||
        (*env)->GetDirectBufferCapacity(env, target) != 3 * count) return JNI_FALSE;
    jfloat *output = (*env)->GetDirectBufferAddress(env, target);
    if (!output) return JNI_FALSE;
    jfloat values[768];
    (*env)->GetFloatArrayRegion(env, table, 0, 768, values);
    if ((*env)->ExceptionCheck(env)) return JNI_FALSE;
    // 配列を固定している間は JNI 呼び出しや待機を行わない。
    const jint *input = (*env)->GetPrimitiveArrayCritical(env, pixels, NULL);
    if (!input) return JNI_FALSE;
    for (int i = 0; i < count; i++) {
        unsigned int pixel = (unsigned int)input[i];
        output[i] = values[(pixel >> 16) & 255];
        output[count + i] = values[256 + ((pixel >> 8) & 255)];
        output[2 * count + i] = values[512 + (pixel & 255)];
    }
    (*env)->ReleasePrimitiveArrayCritical(env, pixels, (void *)input, JNI_ABORT);
    return JNI_TRUE;
}
