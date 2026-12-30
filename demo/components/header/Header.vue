<script setup lang="ts">
const pluginName = 'pinia-plugin-subscription'
</script>

<template>
    <div class="header">
        <div>
            <a href="/">
                <img src="../../assets/logo_pps_125px.png" class="logo" alt="PPS logo" />
            </a>
            <div>
                <h1>{{ pluginName }}</h1>
            </div>
        </div>
    </div>
</template>

<style scoped>
.header {
    display: flex;
    justify-content: space-between;

    &>div {
        display: flex;
        align-items: center;
        min-width: 0;

        div {
            min-width: 0;
            text-align: left;
        }
    }

    h1 {
        margin-bottom: 0;
        overflow-wrap: anywhere;
    }

    h1,
    h2 span {
        color: var(--primary-color);
    }

    h2 {
        margin-top: 0;
        font-size: large;

        span {
            font-weight: bolder;
            font-size: larger;
        }
    }

    .logo {
        margin-right: 25px;
        margin-top: 10px;
        width: 75px;

        &:hover {
            filter: drop-shadow(0 0 2em #d4d250aa);
        }
    }
}
</style>