#include <dlfcn.h>
#include <jni.h>
#include <malloc.h>
#include <stdint.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

// APK 内のモデルを読み取り専用で参照する。ページ境界より後ろのモデル部分だけを Java に渡す。
JNIEXPORT jobject JNICALL
Java_expo_modules_imagesafety_SafetyNative_mapAsset(
        JNIEnv *env, jobject instance, jint fd, jlong offset, jint length) {
    if (fd < 0 || offset < 0 || length <= 0 || offset % 8 != 0) return NULL;
    struct stat64 status;
    if (fstat64(fd, &status) != 0 || offset > status.st_size - length) return NULL;
    size_t prefix = offset % getpagesize();
    size_t size = prefix + (size_t)length;
    void *base = mmap64(NULL, size, PROT_READ, MAP_PRIVATE, fd, offset - (jlong)prefix);
    if (base == MAP_FAILED) return NULL;
    jobject buffer = (*env)->NewDirectByteBuffer(env, (char *)base + prefix, length);
    if (!buffer) munmap(base, size);
    return buffer;
}

// mapAsset が返したバッファを、セッションを閉じた後に一度だけ解放する。
JNIEXPORT void JNICALL
Java_expo_modules_imagesafety_SafetyNative_unmapAsset(JNIEnv *env, jobject instance, jobject buffer) {
    void *data = (*env)->GetDirectBufferAddress(env, buffer);
    jlong length = (*env)->GetDirectBufferCapacity(env, buffer);
    if (!data || length <= 0) return;
    size_t prefix = (uintptr_t)data % getpagesize();
    munmap((char *)data - prefix, prefix + (size_t)length);
}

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
