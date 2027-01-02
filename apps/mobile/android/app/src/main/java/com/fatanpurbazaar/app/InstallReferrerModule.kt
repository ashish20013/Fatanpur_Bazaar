package com.fatanpurbazaar.app

import com.android.installreferrer.api.InstallReferrerClient
import com.android.installreferrer.api.InstallReferrerStateListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * v2 P8c (C151) — Google Play Install Referrer (free library, no network of ours). After an install from an invite
 * (`play.google.com/...&referrer=...ref=CODE`) Play hands the app that referrer string once; JS reads it on the
 * first launch and fills the friend's code at sign-up. Resolves null when Play has nothing (sideloaded APK,
 * emulator without Play, old Play) — never an error the user sees.
 */
class InstallReferrerModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

    override fun getName(): String = "InstallReferrer"

    @ReactMethod
    fun get(promise: Promise) {
        val client = try {
            InstallReferrerClient.newBuilder(reactApplicationContext).build()
        } catch (e: Exception) {
            promise.resolve(null)
            return
        }
        var settled = false
        try {
            client.startConnection(object : InstallReferrerStateListener {
                override fun onInstallReferrerSetupFinished(code: Int) {
                    if (settled) return
                    settled = true
                    try {
                        if (code == InstallReferrerClient.InstallReferrerResponse.OK) {
                            promise.resolve(client.installReferrer.installReferrer)
                        } else {
                            promise.resolve(null)
                        }
                    } catch (e: Exception) {
                        promise.resolve(null)
                    } finally {
                        try { client.endConnection() } catch (_: Exception) {}
                    }
                }

                override fun onInstallReferrerServiceDisconnected() {
                    if (settled) return
                    settled = true
                    promise.resolve(null)
                }
            })
        } catch (e: Exception) {
            if (!settled) {
                settled = true
                promise.resolve(null)
            }
        }
    }
}
