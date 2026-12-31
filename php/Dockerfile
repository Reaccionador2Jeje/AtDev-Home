FROM php:8.4-apache
WORKDIR /app
# Official PHP image includes OpenSSL; ensure the required SQLite driver exists.
RUN php -r 'exit(extension_loaded("pdo_sqlite") ? 0 : 1);' \
 && php -r 'exit(extension_loaded("openssl") ? 0 : 1);' \
 && mkdir -p /data \
 && chown www-data:www-data /data \
 && chmod 700 /data
COPY php/src/ /app/php/src/
COPY php/public/ /app/php/public/
COPY public/style.css /app/public/style.css
RUN sed -i 's#DocumentRoot /var/www/html#DocumentRoot /app/php/public#' /etc/apache2/sites-available/000-default.conf \
 && printf '<Directory /app/php/public>\nOptions -Indexes\nAllowOverride None\nRequire all granted\n</Directory>\n' > /etc/apache2/conf-available/atdev-home.conf \
 && a2enconf atdev-home
ENV HOME_PHP_STORAGE=/data HOME_PHP_ORIGIN=http://127.0.0.1:8780
EXPOSE 80
