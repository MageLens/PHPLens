# Copyright (c)  PHPLens
# SPDX-License-Identifier: Elastic-2.0
# License: see LICENSE in the repository root.

ARG SHOPWARE_IMAGE
FROM ${SHOPWARE_IMAGE}
USER root
# bin/install-coverage stages the integrity-checked Core package for both images.
COPY --chmod=0644 .runtime/core/php-coverage/v1/* /opt/php-coverage/
RUN chmod 0755 /opt/php-coverage
# Root can bypass directory permissions that would block the application.
USER www-data
RUN php -d error_reporting=-1 -d display_errors=stderr -d log_errors=0 -r 'require "/opt/php-coverage/index.php";'
USER root
RUN apk add --no-cache --virtual .pcov-build-deps $PHPIZE_DEPS \
    && sh /opt/php-coverage/build-pcov.sh /opt/pcov \
    && ln -s /opt/pcov/tools /opt/pcov-tools \
    && echo 'extension=/opt/pcov/pcov.so' > "$PHP_INI_DIR/conf.d/pcov.ini" \
    && apk del .pcov-build-deps \
    && php -r 'if (extension_loaded("xdebug")) exit(1);'
WORKDIR /opt/report
RUN cp /opt/php-coverage/composer.json /opt/php-coverage/composer.lock ./ \
    && composer install --no-dev --no-plugins --no-scripts --prefer-dist --no-interaction --no-progress \
    && php /opt/php-coverage/verify.php /opt/report/vendor/autoload.php
COPY --chmod=0644 docker/shopware/coverage.ini /usr/local/etc/php/conf.d/zz-coverage.ini
RUN printf '[www]\nphp_admin_value[auto_prepend_file] = /application/docker/php/collect.php\n' > /usr/local/etc/php-fpm.d/zz-coverage.conf
WORKDIR /var/www/html
